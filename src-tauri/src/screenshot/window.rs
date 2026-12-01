//! 截图覆盖层窗口：按下快捷键时铺满光标所在显示器。
//!
//! 一次截图的顺序：
//! 1. 快捷键线程立刻冻结整块显示器（`frame::freeze`，几十毫秒），此时覆盖层一定是隐藏的；
//! 2. UI 线程把常驻的隐藏覆盖层定位到这块显示器，发 `screenshot-arm`；
//! 3. 页面取走冻结帧画好，调 `screenshot_activate` 显示并抢焦点。
//!
//! 覆盖层在插件启用后预先创建并一直保留：冷启动一个 WebView 要大半秒，
//! 每次截图都现建就做不到「按下即出」。空闲时它只是一个隐藏窗口，画面像素在页面里释放。

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use super::frame::ArmPayload;

/// 窗口 label，同时也是 `?window=` 参数值（对外契约，不要改）。
pub(crate) const WINDOW_LABEL: &str = "screenshot";

/// 通知前端「冻结帧已就绪」的事件名，载荷是 [`ArmPayload`]。
pub const ARM_EVENT: &str = "screenshot-arm";
/// 截图期间按下 Esc（原生热键转发）。
pub const ESCAPE_EVENT: &str = "screenshot-escape";

static SESSION: super::session::CaptureSession = super::session::CaptureSession::new();
static RESTORE_MAIN: AtomicBool = AtomicBool::new(false);
static READY: AtomicBool = AtomicBool::new(false);
/// 每次开始会话加一；看门狗和迟到的回调靠它判断自己是否过期。
static REVISION: AtomicU64 = AtomicU64::new(0);
static SHOWN_REVISION: AtomicU64 = AtomicU64::new(0);
/// 页面还没加载完时先存着，`screenshot_ready` 取走。
static PENDING: Mutex<Option<ArmPayload>> = Mutex::new(None);
static LAST_ESCAPE: Mutex<Option<Instant>> = Mutex::new(None);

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
    }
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
    super::runtime::require_enabled()?;
    if !SESSION.open() {
        return Ok(());
    }
    let revision = REVISION.fetch_add(1, Ordering::AcqRel) + 1;
    let frozen = crate::win32::window::cursor_monitor_rect()
        .ok_or_else(|| "找不到可用的显示器".to_string())
        .and_then(|monitor| super::frame::freeze((monitor.left, monitor.top, monitor.right, monitor.bottom)));
    let payload = match frozen {
        Ok(payload) => payload,
        Err(error) => { SESSION.cancel(); return Err(error); }
    };
    let handle = app.clone();
    app.run_on_main_thread(move || {
        if let Err(error) = arm(&handle, payload) {
            abort(&handle);
            eprintln!("failed to prepare screenshot window: {error}");
        }
    }).map_err(|error| { SESSION.cancel(); super::frame::clear(); error.to_string() })?;
    watchdog(app, revision);
    Ok(())
}

/// UI 线程：定位覆盖层并通知页面。页面还没加载好时由 `screenshot_ready` 补发。
fn arm(app: &AppHandle, mut payload: ArmPayload) -> Result<(), String> {
    super::runtime::require_enabled()?;
    let window = match app.get_webview_window(WINDOW_LABEL) {
        Some(window) => window,
        None => build(app)?,
    };
    position_on_monitor(&window, &payload)?;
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
fn watchdog(app: &AppHandle, revision: u64) {
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        // 冷启动的 WebView 也要在这个时间内加载完。
        tokio::time::sleep(Duration::from_secs(6)).await;
        if REVISION.load(Ordering::Acquire) != revision || !SESSION.active()
            || SHOWN_REVISION.load(Ordering::Acquire) == revision {
            return;
        }
        let inner = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            let ready = READY.load(Ordering::Acquire);
            abort(&inner);
            // 页面从没就绪过就重建，下一次截图换一个新的 WebView。
            if !ready { if let Some(window) = inner.get_webview_window(WINDOW_LABEL) { let _ = window.destroy(); } }
        });
    });
}

/// 放弃这次会话：隐藏窗口、丢掉画面、归还 Esc。UI 线程调用。
fn abort(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(WINDOW_LABEL) { let _ = window.hide(); }
    restore_main(app);
    super::frame::clear();
    if let Ok(mut pending) = PENDING.lock() { *pending = None; }
    super::hotkey::set_escape(false);
    SESSION.cancel();
}

fn restore_main(app: &AppHandle) {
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
    Ok(pending.filter(|_| super::runtime::enabled() && SESSION.active()))
}

/// 取走冻结帧：`[宽 u32 LE][高 u32 LE][RGBA...]`。走 `ipc::Response` 直接回二进制。
#[tauri::command]
pub(crate) async fn screenshot_frame(id: u64) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || super::frame::take(id))
        .await
        .map_err(|error| format!("读取截图画面失败：{error}"))?
        .map(tauri::ipc::Response::new)
}

pub(crate) fn destroyed() {
    READY.store(false, Ordering::Release);
    if let Ok(mut pending) = PENDING.lock() { *pending = None; }
    super::frame::clear();
    super::hotkey::set_escape(false);
    SESSION.cancel();
}

pub(crate) async fn shutdown(app: &AppHandle) -> Result<(), String> {
    REVISION.fetch_add(1, Ordering::AcqRel);
    let handle = app.clone();
    let (sender, receiver) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        destroyed();
        restore_main(&handle);
        let mut errors = Vec::new();
        for (label, window) in handle.webview_windows() {
            if label == WINDOW_LABEL || label.starts_with("pinned-image-") {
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

/// 页面画好冻结帧后调用：显示覆盖层并抢到前台。
#[tauri::command]
pub async fn screenshot_activate(window: WebviewWindow) -> Result<(), String> {
    for attempt in 0..3 {
        let overlay = window.clone();
        let (sender, receiver) = std::sync::mpsc::channel();
        window.run_on_main_thread(move || {
            if !SESSION.active() { let _ = sender.send(true); return; }
            if attempt == 0 {
                if let Some(main) = overlay.app_handle().get_webview_window("main") {
                    if main.is_visible().unwrap_or(false) { RESTORE_MAIN.store(true, Ordering::Release); let _ = main.hide(); }
                }
                let _ = overlay.show();
                let _ = overlay.set_always_on_top(true);
                SHOWN_REVISION.store(REVISION.load(Ordering::Acquire), Ordering::Release);
                super::hotkey::set_escape(true);
            }
            // 不用 tao 的 set_focus 兜底：它会合成一次 Alt 抬起，打断还按着 Alt 的 Alt+A。
            let _ = crate::system::window_focus::focus_window(&overlay);
            let view: &tauri::Webview = overlay.as_ref();
            let _ = view.set_focus();
            let _ = overlay.eval("window.focus(); document.querySelector('.screenshot-overlay')?.focus({preventScroll:true});");
            let _ = sender.send(overlay.hwnd().is_ok_and(|handle| crate::win32::window::foreground_window() == handle));
        }).map_err(|error| error.to_string())?;
        let focused = tauri::async_runtime::spawn_blocking(move || receiver.recv_timeout(Duration::from_secs(2)).unwrap_or(false))
            .await.map_err(|error| error.to_string())?;
        if focused { return Ok(()); }
        tokio::time::sleep(Duration::from_millis(30)).await;
    }
    // 没抢到前台也保留显示：原生 Esc 热键照样能退出，点一下画面也会获得焦点。
    Ok(())
}

/// 原生 Esc：交给页面按当前状态处理（先退文字编辑、关保存弹窗……）。
/// 1 秒内连按两次仍在截图，可能是页面没有响应，原生侧同时强制收起。
pub(crate) fn escape_pressed(app: &AppHandle) {
    if !SESSION.active() { return; }
    let repeated = LAST_ESCAPE.lock().ok().map(|mut last| {
        let now = Instant::now();
        let repeated = last.is_some_and(|previous| now.duration_since(previous) < Duration::from_secs(1));
        *last = Some(now);
        repeated
    }).unwrap_or(false);
    let Some(window) = app.get_webview_window(WINDOW_LABEL) else { return };
    let _ = window.emit(ESCAPE_EVENT, ());
    if repeated {
        let handle = app.clone();
        tauri::async_runtime::spawn(async move { let _ = screenshot_dismiss(handle, window).await; });
    }
}

/// 抓完 / 取消后收起覆盖层（旧名字，和 `screenshot_dismiss` 相同）。
#[tauri::command]
pub async fn screenshot_close(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    screenshot_dismiss(app, window).await
}

/// 收起覆盖层并恢复小岛本体。无论会话处于什么状态都要收起，不能留下关不掉的全屏层。
#[tauri::command]
pub async fn screenshot_dismiss(_app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    let was_active = SESSION.begin_close();
    REVISION.fetch_add(1, Ordering::AcqRel);
    super::hotkey::set_escape(false);
    super::frame::clear();
    let (sender, receiver) = std::sync::mpsc::channel();
    let overlay = window.clone();
    let dispatched = window.run_on_main_thread(move || {
        let hidden = overlay.hide().map_err(|error| error.to_string());
        restore_main(overlay.app_handle());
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
    if was_active { SESSION.finish_close(); } else if result.is_err() { SESSION.cancel(); }
    result
}
