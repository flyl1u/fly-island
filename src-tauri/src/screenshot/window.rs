//! 截图覆盖层窗口：按下快捷键时铺满光标所在显示器。
//!
//! 按需创建，前端监听就绪后才抓屏；连续截图短暂复用，空闲后释放 WebView。
//! 前端抓到干净底图并画好遮罩之后才显示，避免下一轮把自己抓进底图。

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

/// 窗口 label，同时也是 `?window=` 参数值（对外契约，不要改）。
pub(crate) const WINDOW_LABEL: &str = "screenshot";

/// 通知前端"该抓底图了"的事件名。
pub const ARM_EVENT: &str = "screenshot-arm";

/// 一次截图会话是否正在进行（含"按了热键、还在抓底图、窗口尚未显示"的窗口期）。
/// 重复按热键时忽略，否则会重新抓屏、把用户已经框好的区域和标注清空。
static SESSION: super::session::CaptureSession = super::session::CaptureSession::new();
static RESTORE_MAIN: AtomicBool = AtomicBool::new(false);
static TARGET_RECT: std::sync::Mutex<Option<(i32, i32, u32, u32)>> = std::sync::Mutex::new(None);
static READY: AtomicBool = AtomicBool::new(false);
static PENDING_ARM: AtomicBool = AtomicBool::new(false);
static IDLE_REVISION: AtomicU64 = AtomicU64::new(0);
static PREPARING: AtomicBool = AtomicBool::new(false);
static PREVIOUS_FOREGROUND: std::sync::atomic::AtomicIsize = std::sync::atomic::AtomicIsize::new(0);
#[cfg(test)]
pub(super) fn preparing()->bool{PREPARING.load(Ordering::Acquire)}
#[cfg(test)]
pub(super) fn session_active()->bool{SESSION.active()}

fn build(app: &AppHandle) -> Result<WebviewWindow, String> {
    READY.store(false, Ordering::Release);
    // 注意：URL 里只能有 window=screenshot 这一个查询参数。
    // 额外参数会让资产解析丢掉查询串，页面就会退化成小岛、收不到快捷键事件。
    let window = WebviewWindowBuilder::new(app, WINDOW_LABEL, WebviewUrl::App("index.html?window=screenshot".into()))
        .decorations(false)
        // 不透明：整屏画面由页面自己画，透明窗口会让 WebView2 不合成、不接收点击。
        .transparent(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .shadow(false)
        .focused(false)
        .visible(false)
        .build()
        .map_err(|error| format!("无法创建截图窗口：{error}"))?;
    Ok(window)
}

/// Fullscreen transitions can restore a saved visible placement. Hide on the UI thread,
/// then wait for DWM before opening a new duplication session or releasing the hotkey guard.
pub(crate) async fn hide_and_settle(window: WebviewWindow) -> Result<(), String> {
    hide_window(window,false).await
}
async fn hide_window(window:WebviewWindow,preparing:bool)->Result<(),String>{
    let (sender, receiver) = std::sync::mpsc::channel();
    let overlay = window.clone();
    window.run_on_main_thread(move || {
        PREPARING.store(preparing, Ordering::Release);
        let result=hide_with_fallback(
            ||overlay.hwnd().map_err(|e|e.to_string()).and_then(crate::win32::capture_activation::conceal_view),
            ||overlay.hide().map_err(|error|error.to_string()),
        );
        if !preparing{if let Ok(hwnd)=overlay.hwnd(){crate::win32::scroll_panel::restore(hwnd);}}
        let _ = sender.send(result);
    }).map_err(|error| error.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        receiver.recv_timeout(std::time::Duration::from_secs(2))
            .map_err(|error| format!("等待截图窗口隐藏失败：{error}"))??;
        crate::win32::desktop_duplication::wait_for_compositor();
        Ok(())
    }).await.map_err(|error| error.to_string())?
}

/// Cloaking is best effort when closing: an unavailable DWM attribute must never
/// prevent the native hide that releases the overlay and permits the next capture.
fn hide_with_fallback(conceal:impl FnOnce()->Result<(),String>,hide:impl FnOnce()->Result<(),String>)->Result<(),String>{
    if let Err(error)=conceal(){eprintln!("screenshot conceal failed; using native hide: {error}");}
    hide()
}

/// GDI includes layered WebViews on some drivers even at alpha zero. Hide for the copy,
/// then wake the cloaked WebView BEFORE returning IPC so its response cannot be suspended.
pub(crate) async fn capture_frame(window:WebviewWindow,region:super::capture::ScreenRect)->Result<(u32,u32,Vec<u8>),String>{
    // DWM cloak excludes the unpainted window from GDI while keeping the controller awake.
    // Avoid a second hide/show cycle on this verified path; retain the hidden-copy fallback.
    if PREPARING.load(Ordering::Acquire)&&window.hwnd().is_ok_and(crate::win32::capture_activation::is_cloaked){
        return tauri::async_runtime::spawn_blocking(move||{
            crate::win32::desktop_duplication::wait_for_compositor();
            super::capture::capture_rgba_hidden(region)
        }).await.map_err(|error|error.to_string())?;
    }
    hide_window(window.clone(),true).await?;
    let frame=tauri::async_runtime::spawn_blocking(move||super::capture::capture_rgba_hidden(region))
        .await.map_err(|error|error.to_string()).and_then(|frame|frame);
    let (sender,receiver)=std::sync::mpsc::channel();let overlay=window.clone();
    window.run_on_main_thread(move||{
        let result=(||{
            if !SESSION.active(){return Err("截图已取消。".to_string());}
            PREPARING.store(true,Ordering::Release);
            crate::win32::capture_activation::prepare_view(overlay.hwnd().map_err(|e|e.to_string())?)?;
            overlay.show().map_err(|e|e.to_string())
        })();let _=sender.send(result);
    }).map_err(|error|error.to_string())?;
    tauri::async_runtime::spawn_blocking(move||receiver.recv_timeout(std::time::Duration::from_secs(2)))
        .await.map_err(|e|e.to_string())?.map_err(|e|e.to_string())??;
    frame
}

/// 打开（或重新定位）覆盖层。已经在截图时重复按键直接忽略。
pub(crate) fn show_overlay(app: &AppHandle) -> Result<(), String> {
    begin_overlay(app,None)
}

pub(super) fn show_from_hotkey(app:&AppHandle,anchor:windows::Win32::Foundation::HWND)->Result<(),String>{
    begin_overlay(app,Some(anchor))
}

fn begin_overlay(app:&AppHandle,anchor:Option<windows::Win32::Foundation::HWND>)->Result<(),String>{
    super::runtime::require_enabled()?;
    if super::scroll_capture::active_id().is_ok(){return Ok(());}
    // swap 原子地「读取并置位」：第一次拿到 false 继续，重复按键拿到 true 直接返回。
    if !SESSION.open() {
        return Ok(());
    }
    // An ignored repeat must not invalidate the pending startup watchdog.
    IDLE_REVISION.fetch_add(1, Ordering::AcqRel);
    PREVIOUS_FOREGROUND.store(crate::win32::capture_activation::foreground_id(),Ordering::Release);
    if let Some(anchor)=anchor{
        if let Err(error)=crate::win32::capture_activation::prepare(anchor){SESSION.cancel();return Err(error);}
    }
    // 任一步失败都要复位，否则用户卡在「再也按不出截图」的状态。
    dispatch_overlay(app)
}

fn dispatch_overlay(app: &AppHandle) -> Result<(), String> {
    let handle = app.clone();
    app.run_on_main_thread(move || {
        if let Err(error) = show_overlay_inner(&handle) {
            SESSION.cancel(); super::hotkey::release_activation();
            eprintln!("failed to prepare screenshot window: {error}");
        }
    }).map_err(|error| { SESSION.cancel(); super::hotkey::release_activation(); error.to_string() })?;
    arm_watchdog(app);
    Ok(())
}

/// A dispatched overlay must report ready soon; a WebView that never loads would otherwise hold
/// the session open and swallow every later hotkey press until the app restarts.
fn arm_watchdog(app: &AppHandle) {
    let revision = IDLE_REVISION.load(Ordering::Acquire);
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(10)).await;
        if IDLE_REVISION.load(Ordering::Acquire) != revision || !SESSION.active() || READY.load(Ordering::Acquire) || super::scroll_capture::active_id().is_ok() {
            return;
        }
        SESSION.cancel();
        super::hotkey::release_activation();
        let inner = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            if let Some(window) = inner.get_webview_window(WINDOW_LABEL) {
                let _ = window.destroy();
            }
        });
    });
}


fn show_overlay_inner(app: &AppHandle) -> Result<(), String> {
    super::runtime::require_enabled()?;
    let window = match app.get_webview_window(WINDOW_LABEL) {
        Some(window) => window,
        None => build(app)?,
    };
    // Fullscreen placement can restore visibility: conceal BEFORE any hide/move/fullscreen call.
    crate::win32::capture_activation::conceal_view(window.hwnd().map_err(|e|e.to_string())?)?;
    window.hide().map_err(|error| error.to_string())?;
    crate::win32::scroll_panel::restore(window.hwnd().map_err(|e|e.to_string())?);
    position_on_cursor_monitor(app, &window)?;
    restore_viewport(&window)?;
    window.hide().map_err(|error| error.to_string())?;
    PREPARING.store(true,Ordering::Release);
    let hwnd=window.hwnd().map_err(|e|e.to_string())?;
    crate::win32::capture_activation::prepare_view(hwnd)?;
    window.show().map_err(|e|e.to_string())?;
    let view:&tauri::Webview=window.as_ref();let _=view.set_focus();
    eprintln!("capture wake: native_visible={:?}, ready={}",window.is_visible(),READY.load(Ordering::Acquire));
    PENDING_ARM.store(true, Ordering::Release);
    if READY.load(Ordering::Acquire) && PENDING_ARM.swap(false, Ordering::AcqRel) {
        window.emit(ARM_EVENT, ()).map_err(|error| format!("无法通知截图窗口：{error}"))?;
    }
    Ok(())
}

pub(super) fn restore_viewport(window:&WebviewWindow)->Result<(),String>{
    let view:&tauri::Webview=window.as_ref();
    view.set_bounds(tauri::Rect{position:tauri::PhysicalPosition::new(0,0).into(),size:window.inner_size().map_err(|e|e.to_string())?.into()}).map_err(|e|e.to_string())?;
    view.set_auto_resize(false).map_err(|e|e.to_string())
}

#[tauri::command]
pub(crate) fn screenshot_ready(window: WebviewWindow) -> Result<bool, String> {
    if window.label() != WINDOW_LABEL { return Err("无效的截图窗口。".into()); }
    READY.store(true, Ordering::Release);
    eprintln!("capture ready handshake");
    Ok(super::runtime::enabled() && SESSION.active() && PENDING_ARM.swap(false, Ordering::AcqRel))
}

pub(crate) fn destroyed() {
    PREPARING.store(false,Ordering::Release);
    READY.store(false, Ordering::Release);
    PENDING_ARM.store(false, Ordering::Release);
    SESSION.cancel();
}

pub(crate) async fn shutdown(app: &AppHandle) -> Result<(), String> {
    super::hotkey::release_activation();
    super::scroll_capture::stop();
    IDLE_REVISION.fetch_add(1, Ordering::AcqRel);
    let handle = app.clone();
    let (sender, receiver) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        destroyed();
        if RESTORE_MAIN.swap(false, Ordering::AcqRel) {
            if let Some(main) = handle.get_webview_window("main") { let _ = main.show(); }
        }
        let mut errors = Vec::new();
        for (label, window) in handle.webview_windows() {
            if label == WINDOW_LABEL || label.starts_with("pinned-image-") || label.starts_with("screenshot-scroll-") || label.starts_with("screenshot-document-") {
                if let Err(error) = window.destroy() { errors.push(error.to_string()); }
            }
        }
        let _ = sender.send(if errors.is_empty() { Ok(()) } else { Err(errors.join("; ")) });
    }).map_err(|error| error.to_string())?;
    tauri::async_runtime::spawn_blocking(move || receiver.recv_timeout(std::time::Duration::from_secs(5)))
        .await.map_err(|error| error.to_string())?.map_err(|error| error.to_string())?
}

fn release_when_idle(app: AppHandle) {
    let revision = IDLE_REVISION.fetch_add(1, Ordering::AcqRel) + 1;
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(30)).await;
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            if IDLE_REVISION.load(Ordering::Acquire) != revision || SESSION.active() || super::scroll_capture::active_id().is_ok() { return; }
            if let Some(window) = handle.get_webview_window(WINDOW_LABEL) {
                if let Err(error) = window.destroy() { eprintln!("failed to release idle capture window: {error}"); }
            }
            super::capture::release();
        });
    });
}

/// 覆盖层窗口在屏幕上的物理矩形，前端据此抓一张全屏底图。
#[tauri::command]
pub fn screenshot_window_rect(window: WebviewWindow) -> Result<(i32, i32, u32, u32), String> {
    if let Some(region) = *TARGET_RECT.lock().map_err(|error| error.to_string())? { return Ok(region); }
    let position = window.inner_position().map_err(|error| error.to_string())?;
    let size = window.inner_size().map_err(|error| error.to_string())?;
    Ok((position.x, position.y, size.width, size.height))
}

/// 抓完 / 取消后收起覆盖层。
#[tauri::command]
pub async fn screenshot_close(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    screenshot_dismiss(app, window).await
}

/// Fail closed: never strand a blank fullscreen window after a refused activation or copy.
#[tauri::command]
pub(crate) async fn screenshot_failed(app:AppHandle,window:WebviewWindow,title:String,message:String)->Result<(),String>{
    use tauri_plugin_dialog::DialogExt;
    if window.label()!=WINDOW_LABEL{return Err("无效的截图窗口。".into());}
    screenshot_dismiss(app.clone(),window).await?;
    app.dialog().message(message.chars().take(2000).collect::<String>())
        .title(title.chars().take(100).collect::<String>()).kind(tauri_plugin_dialog::MessageDialogKind::Error).show(|_|{});
    Ok(())
}

/// 把窗口铺到光标所在的显示器上（多屏时不要铺到主屏）。
fn position_on_cursor_monitor(app: &AppHandle, window: &WebviewWindow) -> Result<(), String> {
    let cursor = window.cursor_position().ok();
    let monitor = cursor
        .and_then(|point| app.monitor_from_point(point.x, point.y).ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten())
        .ok_or_else(|| "找不到可用的显示器".to_string())?;

    let position = monitor.position();
    let size = monitor.size();
    *TARGET_RECT.lock().map_err(|error| error.to_string())? = Some((position.x, position.y, size.width, size.height));
    // Re-entering fullscreen restores a saved placement and can briefly show an unpainted
    // WebView. Most captures stay on the same monitor and need no native transition at all.
    if window.is_fullscreen().unwrap_or(false)
        && window.inner_position().ok().as_ref() == Some(position)
        && window.inner_size().ok().as_ref() == Some(size) {
        return Ok(());
    }
    // Leave the previous monitor's fullscreen geometry before moving the hidden overlay.
    window.set_fullscreen(false).map_err(|error| error.to_string())?;
    window
        .set_position(tauri::PhysicalPosition::new(position.x, position.y))
        .map_err(|error| error.to_string())?;
    window
        .set_size(tauri::PhysicalSize::new(size.width, size.height))
        .map_err(|error| error.to_string())?;
    // Borderless fullscreen removes Windows' non-client top inset and includes the taskbar area.
    window.set_fullscreen(true).map_err(|error| error.to_string())?;
    Ok(())
}

/// 显示覆盖层并强制抢到前台。必须"先 show 再抢"，否则对隐藏窗口无效。
#[tauri::command]
pub async fn screenshot_activate(window: WebviewWindow) -> Result<(), String> {
    // The page has crossed two animation frames; let that submitted composition reach DWM
    // before removing concealment. A React layout commit alone does not present a GPU frame.
    tauri::async_runtime::spawn_blocking(crate::win32::desktop_duplication::wait_for_compositor)
        .await.map_err(|error|error.to_string())?;
    // HWND focus on a pool thread is ineffective. Focus the Tauri WebView controller
    // on its own UI thread, and confirm its document received focus before returning.
    for _ in 0..8 {
        let overlay = window.clone();
        let (sender, receiver) = std::sync::mpsc::channel();
        window.run_on_main_thread(move || {
            // Scrolling deliberately gives focus back to the source. A late
            // capture activation must neither steal it nor hide its controller.
            if crate::win32::scroll_panel::is_clipped() { let _ = sender.send(true); return; }
            if !SESSION.active() { let _ = sender.send(false); return; }
            if let Some(main) = overlay.app_handle().get_webview_window("main") {
                if main.is_visible().unwrap_or(false) { RESTORE_MAIN.store(true, Ordering::Release); let _ = main.hide(); }
            }
            let _ = overlay.show();
            if let Ok(hwnd)=overlay.hwnd(){let _=crate::win32::capture_activation::reveal(hwnd);}
            PREPARING.store(false,Ordering::Release);
            let _ = overlay.set_always_on_top(true);
            // The app's focus helper avoids tao's synthetic Alt-up fallback, which
            // can interrupt a quickly repeated Alt+A gesture while Alt is still held.
            if let Ok(hwnd)=overlay.hwnd(){let _=crate::win32::capture_activation::foreground(hwnd.0 as isize);}
            let view: &tauri::Webview = overlay.as_ref();
            let _ = view.set_focus();
            let _ = overlay.eval("window.focus(); if (!document.activeElement || document.activeElement === document.body) document.querySelector('.screenshot-overlay')?.focus({preventScroll:true});");
            let focused = overlay.hwnd().is_ok_and(|handle| crate::win32::window::foreground_window() == handle);
            let _ = sender.send(focused);
        }).map_err(|error| error.to_string())?;
        let focused = tauri::async_runtime::spawn_blocking(move || {
            let focused = receiver.recv_timeout(std::time::Duration::from_secs(2)).unwrap_or(false);
            std::thread::sleep(std::time::Duration::from_millis(20));
            focused
        }).await.map_err(|error| error.to_string())?;
        if focused { super::hotkey::release_activation(); return Ok(()); }
        if !SESSION.active() { return Ok(()); }
    }
    if crate::win32::scroll_panel::is_clipped() { super::hotkey::release_activation(); return Ok(()); }
    screenshot_dismiss(window.app_handle().clone(),window).await?;
    Err("无法激活截图窗口，请重新触发截图。".into())
}

/// 收起覆盖层并恢复小岛本体。
#[tauri::command]
pub async fn screenshot_dismiss(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    let was_active = SESSION.begin_close();
    super::hotkey::release_activation();
    // Even an already-cancelled activation must dismiss its native overlay.
    if let Err(error) = hide_and_settle(window.clone()).await { if was_active { SESSION.cancel(); } return Err(error); }
    let restore = app.clone();
    let (sender, receiver) = std::sync::mpsc::channel();
    let dispatched = window.run_on_main_thread(move || {
        if RESTORE_MAIN.swap(false, Ordering::AcqRel) {
            if let Some(main) = restore.get_webview_window("main") { let _ = main.show(); }
        }
        let previous=PREVIOUS_FOREGROUND.swap(0,Ordering::AcqRel);
        if previous!=0{let _=crate::win32::capture_activation::foreground(previous);}
        let _ = sender.send(());
    });
    if let Err(error) = dispatched { if was_active { SESSION.cancel(); } return Err(error.to_string()); }
    let restored = tauri::async_runtime::spawn_blocking(move || receiver.recv_timeout(std::time::Duration::from_secs(2))).await;
    if !matches!(restored, Ok(Ok(()))) { if was_active { SESSION.cancel(); } return Err("恢复截图窗口状态失败，请重试。".into()); }
    if was_active && SESSION.finish_close() {
        dispatch_overlay(&app)?;
    } else { release_when_idle(app); }
    Ok(())
}

#[cfg(test)]
#[path = "native_tests.rs"]
mod native_tests;

#[cfg(test)]
#[path = "focus_tests.rs"]
mod focus_tests;

#[cfg(test)]
#[path = "window_failure_tests.rs"]
mod failure_tests;
