//! 截图覆盖层窗口：按下快捷键时铺满光标所在显示器。
//!
//! 一次截图的顺序：
//! 1. 快捷键线程立刻冻结整块显示器（`frame::freeze`，几十毫秒），此时覆盖层一定是隐藏的；
//! 2. UI 线程把常驻的隐藏覆盖层定位到这块显示器，发 `screenshot-arm`；
//! 3. 页面取走冻结帧画好，调 `screenshot_activate` 显示并抢焦点。
//!
//! 覆盖层在插件启用后预先创建并一直保留：冷启动一个 WebView 要大半秒，
//! 每次截图都现建就做不到「按下即出」。空闲时它只是一个隐藏窗口，画面像素在页面里释放。

use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use super::frame::ArmPayload;
use crate::win32::{capture_activation as activation, screenshot_region};

/// 窗口 label，同时也是 `?window=` 参数值（对外契约，不要改）。
pub(crate) const WINDOW_LABEL: &str = "screenshot";

/// 通知前端「冻结帧已就绪」的事件名，载荷是 [`ArmPayload`]。
pub const ARM_EVENT: &str = "screenshot-arm";
/// 截图期间按下 Esc（原生热键转发）。
pub const ESCAPE_EVENT: &str = "screenshot-escape";

static SESSION: super::session::CaptureSession = super::session::CaptureSession::new();
static RESTORE_MAIN: AtomicBool = AtomicBool::new(false);
static READY: AtomicBool = AtomicBool::new(false);
static SHOWN_ID: AtomicU64 = AtomicU64::new(0);
static PREVIOUS_FOREGROUND: AtomicIsize = AtomicIsize::new(0);
/// 页面还没加载完时先存着，`screenshot_ready` 取走。
static PENDING: Mutex<Option<ArmPayload>> = Mutex::new(None);
static LAST_ESCAPE: Mutex<Option<(u64, Instant)>> = Mutex::new(None);

fn build(app: &AppHandle) -> Result<WebviewWindow, String> {
    READY.store(false, Ordering::Release);
    // 注意：URL 里只能有 window=screenshot 这一个查询参数。
    // 额外参数会让资产解析丢掉查询串，页面就会退化成小岛、收不到快捷键事件。
    let window = WebviewWindowBuilder::new(app, WINDOW_LABEL, WebviewUrl::App("index.html?window=screenshot".into()))
        .decorations(false)
        // 不透明：整屏画面由页面自己画，透明窗口会让 WebView2 不合成、不接收点击。
        .transparent(false)
        .background_color(tauri::window::Color(0, 0, 0, 255))
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .shadow(false)
        .focused(false)
        .visible(false)
        .build()
        .map_err(|error| format!("无法创建截图窗口：{error}"))?;
    if let Ok(handle) = window.hwnd() {
        // 小岛玻璃背景用桌面复制取画面，别把截图覆盖层也取进去。
        crate::win32::desktop_duplication::exclude_from_capture(handle, true);
        crate::win32::window::disable_show_animation(handle);
    }
    // 空闲时只是一个隐藏窗口：让 WebView2 少留缓存，截图时 arm 再调回正常。
    let _ = crate::win32::webview_memory::set_low(&window, true);
    Ok(window)
}

/// 插件启用后在后台预建覆盖层，第一次截图也不用等 WebView 冷启动。
pub(crate) fn prewarm(app: &AppHandle) {
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(1500)).await;
        let inner = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            if super::runtime::enabled() && inner.get_webview_window(WINDOW_LABEL).is_none() {
                if let Err(error) = build(&inner) { eprintln!("failed to prewarm the screenshot window: {error}"); }
            }
        });
    });
}

/// 打开覆盖层。截图进行中或正在关闭时再按直接忽略，不排队。
pub(crate) fn show_overlay(app: &AppHandle) -> Result<(), String> {
    let delay = super::countdown::delay_seconds();
    if delay > 0 { return super::countdown::start(app, delay); }
    open(app, None, false)
}

pub(super) fn show_overlay_now(app: &AppHandle) -> Result<(), String> {
    open(app, None, false)
}

pub(super) fn show_from_hotkey(app: &AppHandle, anchor: windows::Win32::Foundation::HWND, recording: bool) -> Result<(), String> {
    let delay = super::countdown::delay_seconds();
    if !recording && delay > 0 { return super::countdown::start(app, delay); }
    open(app, Some(anchor), recording)
}

pub(super) fn show_recording(app: &AppHandle) -> Result<(), String> {
    open(app, None, true)
}

pub(super) fn return_recording_focus(window: &WebviewWindow) {
    if let Ok(hwnd) = window.hwnd() {
        activation::return_foreground(hwnd.0 as isize, PREVIOUS_FOREGROUND.load(Ordering::Acquire));
    }
}

pub(super) fn restore_recording_selection(window: &WebviewWindow, [x, y, w, h]: [i64; 4]) -> Result<(), String> {
    let position = tauri::PhysicalPosition::new(x as i32, y as i32);
    let size = tauri::PhysicalSize::new(w as u32, h as u32);
    window.set_position(position).map_err(|error| error.to_string())?;
    window.set_size(size).map_err(|error| error.to_string())?;
    window.set_fullscreen(true).map_err(|error| error.to_string())?;
    window.show().map_err(|error| error.to_string())?;
    window.set_focus().map_err(|error| error.to_string())
}

fn open(app: &AppHandle, anchor: Option<windows::Win32::Foundation::HWND>, recording: bool) -> Result<(), String> {
    super::runtime::require_enabled()?;
    let Some(id) = SESSION.open() else { return Ok(()) };
    let previous = activation::foreground_id();
    let frozen = crate::win32::window::cursor_monitor_rect()
        .ok_or_else(|| "找不到可用的显示器".to_string())
        .and_then(|monitor| super::frame::freeze(id, (monitor.left, monitor.top, monitor.right, monitor.bottom)));
    let mut payload = match frozen {
        Ok(payload) => payload,
        Err(error) => {
            if SESSION.begin_close(id) { SESSION.finish_close(id); }
            return Err(error);
        }
    };
    if SESSION.active_id() != Some(id) {
        super::frame::discard(id);
        return Ok(());
    }
    payload.recording = recording;
    PREVIOUS_FOREGROUND.store(previous, Ordering::Release);
    // Retain the foreground grant while the UI thread positions and paints the WebView.
    if let Some(anchor) = anchor { super::hotkey::prepare_activation(anchor, id); }
    let handle = app.clone();
    app.run_on_main_thread(move || {
        if let Err(error) = arm(&handle, payload) {
            abort(&handle, id);
            eprintln!("failed to prepare screenshot window: {error}");
        }
    }).map_err(|error| {
        super::frame::discard(id);
        super::hotkey::release_activation(id);
        if SESSION.begin_close(id) { SESSION.finish_close(id); }
        error.to_string()
    })?;
    watchdog(app, id);
    Ok(())
}

/// UI 线程：定位覆盖层并通知页面。页面还没加载好时由 `screenshot_ready` 补发。
fn arm(app: &AppHandle, mut payload: ArmPayload) -> Result<(), String> {
    super::runtime::require_enabled()?;
    if SESSION.active_id() != Some(payload.id) { return Ok(()); }
    let window = match app.get_webview_window(WINDOW_LABEL) {
        Some(window) => window,
        None => build(app)?,
    };
    position_on_monitor(&window, &payload)?;
    let _ = crate::win32::webview_memory::set_low(&window, false);
    payload.scale = window.scale_factor().map_err(|error| error.to_string())?;
    if READY.load(Ordering::Acquire) {
        window.emit(ARM_EVENT, payload).map_err(|error| format!("无法通知截图窗口：{error}"))?;
    } else if let Ok(mut pending) = PENDING.lock() {
        *pending = Some(payload);
    }
    Ok(())
}

/// 页面必须很快显示出来；一直不显示（WebView 卡住、页面出错）就结束这次会话，
/// 否则后面的快捷键都会被当成「截图进行中」吞掉。
fn watchdog(app: &AppHandle, id: u64) {
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        // 冷启动的 WebView 也要在这个时间内加载完。
        tokio::time::sleep(Duration::from_secs(6)).await;
        let inner = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            if SESSION.active_id() == Some(id) && SHOWN_ID.load(Ordering::Acquire) != id {
                abort(&inner, id);
            }
        });
    });
}

/// 放弃这次会话：隐藏窗口、丢掉画面、归还 Esc。UI 线程调用。
fn abort(app: &AppHandle, id: u64) {
    if !SESSION.begin_close(id) { return; }
    let overlay = app.get_webview_window(WINDOW_LABEL);
    let _ = hide_overlay(app, overlay.as_ref(), id);
    if !READY.load(Ordering::Acquire) {
        if let Some(window) = overlay { let _ = window.destroy(); }
    }
    SESSION.finish_close(id);
}

fn hide_overlay(app: &AppHandle, overlay: Option<&WebviewWindow>, id: u64) -> Result<(), String> {
    if super::recording::panel::forget(id) {
        if let Some(hwnd) = overlay.and_then(|window| window.hwnd().ok()) {
            let _ = crate::win32::recording::set_capture_exclusion(hwnd, false);
        }
    }
    super::recording::export::discard(app, id);
    super::frame::clear();
    if let Ok(mut pending) = PENDING.lock() { *pending = None; }
    super::hotkey::set_escape(false);
    let previous = PREVIOUS_FOREGROUND.swap(0, Ordering::AcqRel);
    restore_main(app);
    let hwnd = overlay.and_then(|view| view.hwnd().ok());
    let foreground = activation::foreground_id();
    if hwnd.is_some_and(|handle| handle.0 as isize == foreground) || super::hotkey::is_activation_window(foreground) {
        activation::return_foreground(foreground, previous);
    }
    super::hotkey::release_activation(id);
    if let Some(view) = overlay {
        if let Err(error) = view.hide() {
            view.destroy().map_err(|destroy| format!("无法隐藏截图窗口：{error}；无法销毁窗口：{destroy}"))?;
        } else if let Some(handle) = hwnd {
            if let Err(error) = screenshot_region::restore(handle) {
                view.destroy().map_err(|destroy| format!("{error}；无法销毁截图窗口：{destroy}"))?;
            } else {
                let _ = crate::win32::webview_memory::set_low(view, true);
            }
        }
    }
    Ok(())
}

pub(super) fn hide_main_for_overlay(app: &AppHandle) {
    if let Some(main) = app.get_webview_window("main") {
        if main.is_visible().unwrap_or(false) {
            RESTORE_MAIN.store(true, Ordering::Release);
            let _ = main.hide();
        }
    }
}

pub(super) fn restore_main(app: &AppHandle) {
    if RESTORE_MAIN.swap(false, Ordering::AcqRel) {
        if let Some(main) = app.get_webview_window("main") { let _ = main.show(); }
    }
}

/// 页面加载完成的握手；返回页面加载期间到达的那次截图。
#[tauri::command]
pub(crate) fn screenshot_ready(window: WebviewWindow) -> Result<Option<ArmPayload>, String> {
    if window.label() != WINDOW_LABEL { return Err("无效的截图窗口。".into()); }
    READY.store(true, Ordering::Release);
    let pending = PENDING.lock().map_err(|error| error.to_string())?.take();
    Ok(pending.filter(|payload| super::runtime::enabled() && SESSION.active_id() == Some(payload.id)))
}

/// 取走冻结帧：`[宽 u32 LE][高 u32 LE][RGBA...]`。走 `ipc::Response` 直接回二进制。
#[tauri::command]
pub(crate) async fn screenshot_frame(id: u64) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || super::frame::take(id))
        .await
        .map_err(|error| format!("读取截图画面失败：{error}"))?
        .map(tauri::ipc::Response::new)
}

pub(crate) fn destroyed(app: &AppHandle) {
    super::recording::stop_active();
    READY.store(false, Ordering::Release);
    if let Ok(mut pending) = PENDING.lock() { *pending = None; }
    super::frame::clear();
    super::hotkey::set_escape(false);
    let id = SESSION.active_id();
    SESSION.invalidate();
    if let Some(id) = id {
        super::recording::export::discard(app, id);
        super::recording::panel::forget(id);
        super::scroll_capture::cancel(id);
        super::hotkey::release_activation(id);
    }
}

pub(crate) async fn shutdown(app: &AppHandle) -> Result<(), String> {
    super::countdown::cancel();
    let handle = app.clone();
    let (sender, receiver) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        if let Some(id) = SESSION.active_id() {
            let _ = hide_overlay(&handle, handle.get_webview_window(WINDOW_LABEL).as_ref(), id);
        }
        destroyed(&handle);
        restore_main(&handle);
        let mut errors = Vec::new();
        for (label, window) in handle.webview_windows() {
            if label == WINDOW_LABEL || label.starts_with("pinned-image-") || super::scroll_capture::owns_window(&label) {
                if let Err(error) = window.destroy() { errors.push(error.to_string()); }
            }
        }
        let _ = sender.send(if errors.is_empty() { Ok(()) } else { Err(errors.join("; ")) });
    }).map_err(|error| error.to_string())?;
    tauri::async_runtime::spawn_blocking(move || receiver.recv_timeout(Duration::from_secs(5)))
        .await.map_err(|error| error.to_string())?.map_err(|error| error.to_string())?
}

/// 把窗口铺到冻结的那块显示器上。还在同一块屏上就什么都不做：
/// 进出全屏会恢复旧位置，可能露出一帧没画好的 WebView。
fn position_on_monitor(window: &WebviewWindow, payload: &ArmPayload) -> Result<(), String> {
    let position = tauri::PhysicalPosition::new(payload.x, payload.y);
    let size = tauri::PhysicalSize::new(payload.width, payload.height);
    if window.is_fullscreen().unwrap_or(false)
        && window.inner_position().ok() == Some(position)
        && window.inner_size().ok() == Some(size) {
        return Ok(());
    }
    window.set_fullscreen(false).map_err(|error| error.to_string())?;
    window.set_position(position).map_err(|error| error.to_string())?;
    window.set_size(size).map_err(|error| error.to_string())?;
    // 无边框全屏去掉 Windows 的顶部非客户区，并盖住任务栏。
    window.set_fullscreen(true).map_err(|error| error.to_string())?;
    // 切换全屏可能把窗口带出来；画面还没提交，先保持隐藏。
    window.hide().map_err(|error| error.to_string())?;
    Ok(())
}

pub(super) fn screen_bounds(window: &WebviewWindow) -> Result<[i64; 4], String> {
    let hwnd = window.hwnd().map_err(|error| error.to_string())?;
    let rect = crate::win32::window::monitor_rect(hwnd).ok_or("找不到截图显示器")?;
    Ok([rect.left.into(), rect.top.into(), (rect.right - rect.left).into(), (rect.bottom - rect.top).into()])
}

#[cfg(test)]
pub(super) fn preparing() -> bool {
    SESSION.active_id().is_some_and(|id| SHOWN_ID.load(Ordering::Acquire) != id)
}

#[cfg(test)]
pub(super) fn session_active() -> bool { SESSION.active_id().is_some() }

/// 页面画好冻结帧后调用：显示覆盖层并抢到前台。
#[tauri::command]
pub async fn screenshot_activate(window: WebviewWindow, id: Option<u64>) -> Result<(), String> {
    if window.label() != WINDOW_LABEL { return Err("无效的截图窗口。".into()); }
    let Some(id) = id.or_else(|| SESSION.active_id()) else { return Ok(()) };
    activate(window, id).await
}

pub(super) async fn activate(window: WebviewWindow, id: u64) -> Result<(), String> {
    for attempt in 0..8 {
        let overlay = window.clone();
        let (sender, receiver) = std::sync::mpsc::channel();
        window.run_on_main_thread(move || {
            if SESSION.active_id() != Some(id) {
                let _ = sender.send(Ok(true));
                return;
            }
            let result = (|| {
            let hwnd = overlay.hwnd().map_err(|error| error.to_string())?;
            if attempt == 0 {
                hide_main_for_overlay(overlay.app_handle());
                overlay.show().map_err(|error| error.to_string())?;
                if activation::is_cloaked(hwnd) { activation::reveal(hwnd)?; }
                let _ = overlay.set_always_on_top(true);
                SHOWN_ID.store(id, Ordering::Release);
                super::hotkey::set_escape(true);
            }
            // No input-queue attachment or synthetic Alt key on the hotkey path.
            if !activation::foreground(hwnd.0 as isize) || activation::foreground_id() != hwnd.0 as isize {
                return Ok(Some(false));
            }
            let view: &tauri::Webview = overlay.as_ref();
            view.set_focus().map_err(|error| error.to_string())?;
            let reply = sender.clone();
            overlay.eval_with_callback(
                "(() => { document.querySelector('.screenshot-overlay')?.focus({preventScroll:true}); return document.hasFocus(); })()",
                move |result| { let _ = reply.send(Ok(result == "true")); },
            ).map_err(|error| error.to_string())?;
            Ok::<_, String>(None)
            })();
            match result {
                Ok(Some(focused)) => { let _ = sender.send(Ok(focused)); }
                Err(error) => { let _ = sender.send(Err(error)); }
                Ok(None) => {}
            }
        }).map_err(|error| error.to_string())?;
        let focused = tauri::async_runtime::spawn_blocking(move || receiver.recv_timeout(Duration::from_secs(2)))
            .await.map_err(|error| error.to_string())?.map_err(|error| error.to_string())??;
        if focused {
            super::hotkey::release_activation(id);
            return Ok(());
        }
        tokio::time::sleep(Duration::from_millis(30)).await;
    }
    Err("无法激活截图窗口，请重新触发截图。".into())
}

/// 原生 Esc：交给页面按当前状态处理（先退文字编辑、关保存弹窗……）。
/// 1 秒内连按两次仍在截图，可能是页面没有响应，原生侧同时强制收起。
pub(crate) fn escape_pressed(app: &AppHandle) {
    if super::countdown::cancel() { return; }
    let Some(id) = SESSION.active_id() else { return };
    if super::scroll_capture::cancel(id) { return; }
    let repeated = LAST_ESCAPE.lock().ok().map(|mut last| {
        let now = Instant::now();
        let repeated = last.is_some_and(|(last_id, previous)| last_id == id && now.duration_since(previous) < Duration::from_secs(1));
        *last = Some((id, now));
        repeated
    }).unwrap_or(false);
    let Some(window) = app.get_webview_window(WINDOW_LABEL) else { return };
    let _ = window.emit(ESCAPE_EVENT, id);
    if repeated {
        tauri::async_runtime::spawn(async move { let _ = dismiss(window, id).await; });
    }
}

/// 抓完 / 取消后收起覆盖层（旧名字，和 `screenshot_dismiss` 相同）。
#[tauri::command]
pub async fn screenshot_close(window: WebviewWindow) -> Result<(), String> {
    screenshot_dismiss(window, None).await
}

/// 收起覆盖层并恢复小岛本体。无论会话处于什么状态都要收起，不能留下关不掉的全屏层。
#[tauri::command]
pub async fn screenshot_dismiss(window: WebviewWindow, id: Option<u64>) -> Result<(), String> {
    if window.label() != WINDOW_LABEL { return Err("无效的截图窗口。".into()); }
    let Some(id) = id.or_else(|| SESSION.active_id()) else { return Ok(()) };
    dismiss(window, id).await
}

pub(super) fn active_capture() -> Option<u64> { SESSION.active_id() }

pub(super) async fn dismiss(window: WebviewWindow, id: u64) -> Result<(), String> {
    if !SESSION.begin_close(id) { return Ok(()); }
    let (sender, receiver) = std::sync::mpsc::channel();
    let overlay = window.clone();
    let dispatched = window.run_on_main_thread(move || {
        if !SESSION.is_closing(id) { let _ = sender.send(Ok(())); return; }
        let hidden = hide_overlay(overlay.app_handle(), Some(&overlay), id);
        let _ = sender.send(hidden);
    });
    let result = match dispatched {
        Ok(()) => tauri::async_runtime::spawn_blocking(move || {
            let hidden = receiver.recv_timeout(Duration::from_secs(2))
                .map_err(|error| format!("等待截图窗口隐藏失败：{error}"))?;
            // 等 DWM 把隐藏合成上屏，下一次冻结帧里才不会残留覆盖层。
            crate::win32::desktop_duplication::wait_for_compositor();
            hidden
        }).await.map_err(|error| error.to_string()).and_then(|result| result),
        Err(error) => Err(error.to_string()),
    };
    SESSION.finish_close(id);
    result
}

#[tauri::command]
pub(crate) async fn screenshot_failed(
    window: WebviewWindow, id: u64, title: String, message: String, diagnostic: Option<super::start_failure::StartFailure>,
) -> Result<(), String> {
    use tauri_plugin_dialog::DialogExt;
    if window.label() != WINDOW_LABEL { return Err("无效的截图窗口。".into()); }
    if SESSION.active_id() != Some(id) { return Ok(()); }
    if let Some(diagnostic) = &diagnostic { diagnostic.record(window.scale_factor().ok()); }
    let app = window.app_handle().clone();
    dismiss(window, id).await?;
    // A new capture can already be in progress when the old close finishes.
    if SESSION.active_id().is_none() {
        rebuild_overlay(&app);
        app.dialog().message(message.chars().take(2000).collect::<String>())
            .title(title.chars().take(100).collect::<String>()).kind(tauri_plugin_dialog::MessageDialogKind::Error).show(|_| {});
    }
    Ok(())
}

/// 常驻的隐藏覆盖层在显示器缩放切换后可能一直带着旧的 DPI / 视口，之后每次截图都会同样失败。
/// 启动失败就换一个新窗口：只走失败这条路，正常截图仍复用常驻窗口；后台预建，下次按快捷键不用等冷启动。
fn rebuild_overlay(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if SESSION.active_id().is_some() { return; }
        if let Some(window) = handle.get_webview_window(WINDOW_LABEL) {
            if window.destroy().is_err() { return; }
        }
        prewarm(&handle);
    });
}
