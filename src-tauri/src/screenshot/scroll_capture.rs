//! A scrolling session owns its input observer and two viewport-sized frames only.
use super::{
    document_store as store,
    scroll_match::{self, Match},
};
use crate::win32::scroll_input;
use image::RgbaImage;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    mpsc, Mutex,
};
use std::time::{Duration, Instant};
use tauri::{Emitter, Manager};

pub(super) enum Command {
    Wheel(i32),
    Auto(bool),
    PointerLeave,
    Finish(String),
    Cancel,
}
static ACTIVE: Mutex<Option<(String, mpsc::Sender<Command>)>> = Mutex::new(None);
static RUNNING: AtomicBool = AtomicBool::new(false);
const PROGRESS_EVENT: &str = "screenshot-scroll-progress";
const DOCUMENT_PREFIX: &str = "screenshot-document-";
const CONTROLLER_PREFIX: &str = "screenshot-scroll-";

struct ScrollLease;
impl ScrollLease {
    fn acquire() -> Result<Self, String> {
        RUNNING
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .map(|_| Self)
            .map_err(|_| "已有长截图正在进行".into())
    }
}
impl Drop for ScrollLease {
    fn drop(&mut self) {
        if let Ok(mut active) = ACTIVE.lock() {
            *active = None;
        }
        RUNNING.store(false, Ordering::Release);
    }
}
#[cfg(test)]
static FAIL_NEXT_FRAME: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
#[cfg(test)]
pub(super) fn fail_next_frame() {
    FAIL_NEXT_FRAME.store(true, std::sync::atomic::Ordering::Release);
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Progress {
    width: u32,
    height: u64,
    automatic: bool,
    status: String,
    previews: Vec<store::Tile>,
    edge: &'static str,
}
fn progress(document: &store::Document) -> Progress {
    let info = document.info();
    Progress {
        width: info.width,
        height: info.height,
        automatic: document.automatic,
        status: document.status.clone(),
        edge: if document.minimum < 0 && document.position == document.minimum {
            "top"
        } else {
            "bottom"
        },
        previews: info
            .tiles
            .into_iter()
            .map(|mut tile| {
                tile.path = tile.path.replace("/capture-", "/preview-");
                tile
            })
            .collect(),
    }
}
pub(super) fn current(window: &tauri::WebviewWindow) -> Result<Progress, String> {
    let shared = store::from_window(window)?;
    let doc = shared.lock().map_err(|e| e.to_string())?;
    Ok(progress(&doc))
}
fn publish(app: &tauri::AppHandle, document: &store::Document) {
    let _ = app.emit_to(
        super::window::WINDOW_LABEL,
        PROGRESS_EVENT,
        progress(document),
    );
    let _ = app.emit_to(
        format!("{CONTROLLER_PREFIX}{}", document.id),
        PROGRESS_EVENT,
        progress(document),
    );
}
fn publish_changed(
    app: &tauri::AppHandle,
    document: &store::Document,
    last: &mut Option<(u64, bool, String)>,
) {
    let state = (
        document.revision,
        document.automatic,
        document.status.clone(),
    );
    if last.as_ref() != Some(&state) {
        publish(app, document);
        *last = Some(state);
    }
}
fn frame(region: (i32, i32, i32, i32)) -> Result<RgbaImage, String> {
    #[cfg(test)]
    if FAIL_NEXT_FRAME.swap(false, std::sync::atomic::Ordering::AcqRel) {
        return Err("owned injected frame failure".into());
    }
    let (w, h, bytes) = super::capture::capture_screen(region)?;
    RgbaImage::from_raw(w, h, bytes).ok_or_else(|| "抓屏像素数量不一致".into())
}
fn raise_panel(app: &tauri::AppHandle) {
    let app = app.clone();
    let ui = app.clone();
    let _ = app.run_on_main_thread(move || {
        if crate::win32::scroll_panel::is_clipped() {
            if let Some(w) = ui.get_webview_window("screenshot") {
                if let Ok(hwnd) = w.hwnd() {
                    crate::win32::capture_activation::raise(hwnd);
                }
            }
        }
    });
}

pub(super) fn open_window(
    app: &tauri::AppHandle,
    id: &str,
    kind: &str,
    region: (i32, i32, i32, i32),
) -> Result<(), String> {
    let (send, receive) = mpsc::sync_channel(1);
    let app2 = app.clone();
    let id = id.to_string();
    let kind = kind.to_string();
    app.run_on_main_thread(move || {
        let result = (|| {
            super::runtime::require_enabled()?;
            let controller = kind == "scroll";
            let label = format!("screenshot-{kind}-{id}");
            let monitor = app2
                .monitor_from_point(f64::from(region.0), f64::from(region.1))
                .map_err(|e| e.to_string())?;
            let scale = monitor.as_ref().map_or(1.0, |m| m.scale_factor());
            let width: f64 = if controller { 220.0 } else { 1100.0 };
            let height: f64 = if controller { 480.0 } else { 760.0 };
            let (width, height) = monitor
                .as_ref()
                .map(|m| {
                    (
                        width.min(f64::from(m.size().width) / scale - 16.0),
                        height.min(f64::from(m.size().height) / scale - 16.0),
                    )
                })
                .unwrap_or((width, height));
            let window = tauri::WebviewWindowBuilder::new(
                &app2,
                &label,
                tauri::WebviewUrl::App(format!("index.html?window=screenshot-{kind}").into()),
            )
            .title("Fly Island")
            .inner_size(width, height)
            .min_inner_size(180.0, 200.0)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(!controller)
            .focused(!controller && super::window::active_capture().is_none())
            .visible(false)
            .build()
            .map_err(|e| e.to_string())?;
            if controller {
                if let Some(m) = monitor {
                    let right = m.position().x + m.size().width as i32;
                    let bottom = m.position().y + m.size().height as i32;
                    let panel_width = (width * scale).round() as i32;
                    let panel_height = (height * scale).round() as i32;
                    let x = if region.2 + panel_width + 8 < right {
                        region.2 + 8
                    } else {
                        region.0 - panel_width - 8
                    };
                    let _ = window.set_position(tauri::PhysicalPosition::new(
                        x.max(m.position().x + 4).min(right - panel_width - 4),
                        region
                            .1
                            .max(m.position().y + 4)
                            .min(bottom - panel_height - 4),
                    ));
                }
                if let Ok(hwnd) = window.hwnd() {
                    crate::win32::desktop_duplication::exclude_from_capture(hwnd, true);
                }
            } else {
                let _ = window.center();
            }
            window.show().map_err(|e| e.to_string())?;
            Ok(())
        })();
        let _ = send.send(result);
    })
    .map_err(|e| e.to_string())?;
    receive
        .recv_timeout(Duration::from_secs(10))
        .map_err(|e| e.to_string())?
}

#[tauri::command]
#[expect(
    clippy::too_many_arguments,
    reason = "Existing capture IPC plus optional reusable panel rectangle"
)]
pub(crate) async fn screenshot_scroll_start(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    rect: [i32; 4],
    delta: i32,
    automatic: bool,
    annotations: String,
    point: Option<[i32; 2]>,
    panel: Option<[i32; 4]>,
) -> Result<(), String> {
    super::runtime::require_enabled()?;
    if window.label() != "screenshot" {
        return Err("无效的截图窗口".into());
    }
    let capture_id = super::window::active_capture().ok_or("截图会话已结束")?;
    let [x, y, w, h] = rect;
    if w <= 0 || h < 40 {
        return Err("请选择高度至少 40 像素的滚动区域".into());
    }
    let region = (
        x,
        y,
        x.checked_add(w).ok_or("选区无效")?,
        y.checked_add(h).ok_or("选区无效")?,
    );
    let bounds = super::window::screen_bounds(&window)?;
    if !fits_display(rect, bounds) || panel.is_some_and(|panel| !fits_display(panel, bounds)) {
        return Err("选区或控制面板超出当前显示器".into());
    }
    let lease = ScrollLease::acquire()?;
    let transition = if let Some(panel) = panel {
        match clip_panel(window.clone(), panel, capture_id).await {
            Ok(transition) => Some(transition),
            Err(error) => {
                restore_selection(window, capture_id).await?;
                return Err(error);
            }
        }
    } else {
        window.hide().map_err(|error| error.to_string())?;
        None
    };
    let (send, receive) = mpsc::channel();
    let tx = send.clone();
    // Install the outside shade before image encoding or document setup, so the
    // frozen selection does not turn into a bright desktop during that work.
    let controller = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
    let observed = scroll_input::observe_below(
        (x, y, w, h),
        std::sync::Arc::new(move |signal| {
            let _ = tx.send(match signal {
                scroll_input::Signal::Wheel(delta) => Command::Wheel(delta),
                scroll_input::Signal::Escape => Command::Finish("edit".into()),
            });
        }),
        controller,
    );
    let observer = match observed {
        Ok(observer) => observer,
        Err(error) => {
            drop(transition);
            restore_selection(window, capture_id).await?;
            return Err(error);
        }
    };
    let app2 = app.clone();
    let overlay = window.clone();
    let started = tauri::async_runtime::spawn_blocking(move || {
        crate::win32::desktop_duplication::wait_for_compositor();
        let initial = frame(region)?;
        super::runtime::require_enabled()?;
        if super::window::active_capture() != Some(capture_id) {
            return Err("截图会话已结束".into());
        }
        let point = scroll_point(region, point.unwrap_or([x + w / 2, y + h / 2]), panel)
            .ok_or("控制面板挡住了选区，请移开后重试")?;
        let target = scroll_input::target_at(point.0, point.1);
        if target == 0 {
            return Err("找不到滚动窗口".into());
        }
        let shared = store::create(&app2, &initial, annotations)?;
        let id = shared.lock().map_err(|e| e.to_string())?.id.clone();
        *ACTIVE.lock().map_err(|e| e.to_string())? = Some((id.clone(), send.clone()));
        if let Err(e) = if panel.is_none() {
            open_window(&app2, &id, "scroll", region)
        } else {
            Ok(())
        } {
            if let Ok(mut slot) = ACTIVE.lock() {
                *slot = None;
            }
            store::remove(&id);
            return Err(e);
        }
        std::thread::spawn(move || {
            let outcome = run(
                &app2, &shared, initial, region, target, point, receive, delta, automatic, panel,
                observer,
            );
            let action = outcome.unwrap_or_else(|error| {
                if let Ok(mut doc) = shared.lock() {
                    let _ = doc.finish_static();
                    doc.status = error;
                    doc.live = false;
                    doc.automatic = false;
                    doc.view = "edit".into();
                }
                "edit".into()
            });
            if let Some(control) = app2.get_webview_window(&format!("{CONTROLLER_PREFIX}{id}")) {
                let _ = control.close();
            }
            drop(lease);
            let dismissed =
                tauri::async_runtime::block_on(super::window::dismiss(overlay, capture_id));
            if let Err(error) = dismissed {
                eprintln!("failed to hide scroll capture: {error}");
            }
            if action == "cancel" || !super::runtime::enabled() {
                store::remove(&id);
            } else if let Err(error) = open_window(&app2, &id, "document", region) {
                store::remove(&id);
                eprintln!("failed to open the screenshot document: {error}");
            }
        });
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())
    .and_then(|result| result);
    drop(transition);
    if started.is_err() {
        restore_selection(window, capture_id).await?;
    }
    started
}

#[expect(
    clippy::too_many_arguments,
    reason = "A session owns the source window, initial viewport and control channel"
)]
fn run(
    app: &tauri::AppHandle,
    shared: &store::Shared,
    mut previous: RgbaImage,
    region: (i32, i32, i32, i32),
    target: isize,
    point: (i32, i32),
    receiver: mpsc::Receiver<Command>,
    delta: i32,
    automatic: bool,
    panel: Option<[i32; 4]>,
    observer: scroll_input::Observer,
) -> Result<String, String> {
    let controller = super::scroll_controller::Controller::start(
        app.clone(),
        shared.lock().map_err(|e| e.to_string())?.id.clone(),
        region,
        panel,
    );
    if let Some(control) = app.get_webview_window(&format!(
        "screenshot-scroll-{}",
        shared.lock().map_err(|e| e.to_string())?.id
    )) {
        let _ = control.hwnd().map(crate::win32::capture_activation::raise);
    }
    scroll_input::focus_target(target);
    let (cx, cy) = point;
    let anchor = (cx - region.0) as u32;
    let tx = ACTIVE
        .lock()
        .map_err(|e| e.to_string())?
        .as_ref()
        .ok_or("采集已结束")?
        .1
        .clone();
    let automatic_input = super::scroll_auto::AutoScroll::new(region, point, target, move || {
        let _ = tx.send(Command::PointerLeave);
    });
    automatic_input.set(automatic)?;
    raise_panel(app);
    let mut auto = automatic;
    let mut direction = if delta > 0 { -1 } else { 1 };
    let mut watch = Instant::now();
    let mut uncertain = 0;
    let mut unchanged = 0;
    let mut published = None;
    let mut capture_error = false;
    if delta != 0 {
        scroll_input::wheel(target, cx, cy, delta)?;
        watch = Instant::now() + Duration::from_millis(700);
    }
    let action = loop {
        if !super::runtime::enabled() {
            break "cancel".into();
        }
        let ticking = auto || Instant::now() < watch;
        // Touchpads, scrollbar drags and application animation need not produce a
        // WH_MOUSE_LL wheel. Watch the selected pixels at low cadence only while
        // this explicit capture session exists; accelerate after observed motion.
        let command =
            match receiver.recv_timeout(Duration::from_millis(if ticking { 65 } else { 250 })) {
                Ok(c) => Some(c),
                Err(mpsc::RecvTimeoutError::Timeout) => None,
                Err(_) => break "cancel".into(),
            };
        let observed_wheel = matches!(&command, Some(Command::Wheel(_)));
        let retry = observed_wheel || matches!(&command, Some(Command::Auto(true)));
        match command {
            Some(Command::Wheel(delta)) => {
                direction = if delta > 0 { -1 } else { 1 };
                auto = false;
                automatic_input.set(false)?;
                unchanged = 0;
                uncertain = 0;
                watch = Instant::now() + Duration::from_millis(700);
            }
            Some(Command::PointerLeave) => {
                auto = false;
                watch = Instant::now() + Duration::from_millis(700);
                if let Ok(mut doc) = shared.lock() {
                    doc.status = "pointer".into();
                }
            }
            Some(Command::Auto(value)) => {
                auto = value;
                if value {
                    direction = 1;
                }
                automatic_input.set(value)?;
                if value {
                    raise_panel(app);
                }
                watch = Instant::now() + Duration::from_millis(700);
                unchanged = 0;
                uncertain = 0;
            }
            Some(Command::Finish(action)) => break action,
            Some(Command::Cancel) => break "cancel".into(),
            None => {}
        }
        if capture_error && !retry {
            continue;
        }
        {
            let current = match frame(region) {
                Ok(frame) => {
                    capture_error = false;
                    frame
                }
                Err(error) => {
                    eprintln!("scroll frame paused: {error}");
                    capture_error = true;
                    auto = false;
                    automatic_input.set(false)?;
                    let mut doc = shared.lock().map_err(|e| e.to_string())?;
                    doc.status = error;
                    doc.automatic = false;
                    publish_changed(app, &doc, &mut published);
                    continue;
                }
            };
            let hint = if auto || observed_wheel { direction } else { 0 };
            let registered = scroll_match::register_at(&previous, &current, hint, None, anchor);
            #[cfg(test)]
            if let Some(folder) = std::env::var_os("FLY_SCROLL_FRAME_PROBE") {
                let folder = std::path::PathBuf::from(folder);
                let _ = std::fs::create_dir_all(&folder);
                static SAMPLE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
                let n = SAMPLE.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                let _ = previous.save(folder.join(format!("{n:04}-previous.png")));
                let _ = current.save(folder.join(format!("{n:04}-current.png")));
                println!("scroll frame {n}: direction {direction}, {registered:?}");
            }
            let mut doc = shared.lock().map_err(|e| e.to_string())?;
            doc.automatic = auto;
            match registered {
                Match::Shift(shift) => {
                    doc.observe_motion(&previous, &current, anchor, shift);
                    doc.append(&current, shift)?;
                    previous = current;
                    direction = shift.signum();
                    watch = Instant::now() + Duration::from_millis(700);
                    unchanged = 0;
                    uncertain = 0;
                    doc.status.clear();
                }
                Match::Still => {
                    unchanged += 1;
                    if auto && unchanged >= 15 {
                        auto = false;
                        automatic_input.set(false)?;
                        doc.automatic = false;
                        doc.status = "end".into();
                    }
                }
                Match::Uncertain => {
                    uncertain += 1;
                    if uncertain == 4 {
                        watch = Instant::now() + Duration::from_millis(700);
                        auto = false;
                        automatic_input.set(false)?;
                        doc.automatic = false;
                        doc.status = "overlap".into();
                    }
                }
            }
            publish_changed(app, &doc, &mut published);
        }
    };
    drop(controller);
    eprintln!("scroll finish requested: {action}");
    automatic_input.set(false)?;
    if action != "cancel" {
        std::thread::sleep(Duration::from_millis(120));
        let current = frame(region);
        let matched = current
            .as_ref()
            .ok()
            .map(|current| scroll_match::register_at(&previous, current, 0, None, anchor));
        let mut doc = shared.lock().map_err(|e| e.to_string())?;
        match (current, matched) {
            (Ok(current), Some(Match::Shift(shift))) => {
                doc.observe_motion(&previous, &current, anchor, shift);
                doc.append(&current, shift)?;
            }
            (Err(error), _) => doc.status = error,
            (_, Some(Match::Uncertain)) => doc.status = "overlap".into(),
            _ => {}
        }
    }
    drop(automatic_input);
    drop(observer);
    let mut doc = shared.lock().map_err(|e| e.to_string())?;
    if action != "cancel" {
        doc.finish_static()?;
    }
    doc.live = false;
    doc.automatic = false;
    doc.view = action.clone();
    Ok(action)
}

#[tauri::command]
pub(crate) fn screenshot_scroll_control(
    window: tauri::WebviewWindow,
    action: String,
) -> Result<Progress, String> {
    let id = if window.label() == "screenshot" {
        active_id()?
    } else {
        window
            .label()
            .strip_prefix("screenshot-scroll-")
            .ok_or("无效的长截图窗口")?
            .to_string()
    };
    if action != "status" {
        let slot = ACTIVE.lock().map_err(|e| e.to_string())?;
        let (active, tx) = slot.as_ref().ok_or("采集已结束")?;
        if active != &id {
            return Err("采集会话已变更".into());
        }
        let command = match action.as_str() {
            "auto" => Command::Auto(true),
            "pause" => Command::Auto(false),
            "cancel" => Command::Cancel,
            "edit" | "ocr" | "pin" => Command::Finish(action),
            _ => return Err("不支持的操作".into()),
        };
        tx.send(command).map_err(|e| e.to_string())?;
    }
    current(&window)
}
pub(crate) fn stop() {
    if let Ok(slot) = ACTIVE.lock() {
        if let Some((_, tx)) = slot.as_ref() {
            let _ = tx.send(Command::Cancel);
        }
    }
}
pub(super) fn finish_from_escape() -> bool {
    ACTIVE.lock().is_ok_and(|slot| {
        slot.as_ref()
            .is_some_and(|(_, tx)| tx.send(Command::Finish("edit".into())).is_ok())
    })
}
pub(super) fn owns_window(label: &str) -> bool {
    label.starts_with(DOCUMENT_PREFIX) || label.starts_with(CONTROLLER_PREFIX)
}
#[tauri::command]
pub(crate) fn screenshot_scroll_active() -> Result<bool, String> {
    Ok(ACTIVE.lock().map_err(|error| error.to_string())?.is_some())
}
pub(crate) fn destroyed(label: &str) {
    if let Some(id) = label.strip_prefix("screenshot-document-") {
        store::remove(id);
    }
    if let Some(id) = label.strip_prefix("screenshot-scroll-") {
        if let Ok(slot) = ACTIVE.lock() {
            if let Some((active, tx)) = slot.as_ref() {
                if active == id {
                    let _ = tx.send(Command::Cancel);
                }
            }
        }
    }
}

pub(super) fn active_id() -> Result<String, String> {
    ACTIVE
        .lock()
        .map_err(|e| e.to_string())?
        .as_ref()
        .map(|(id, _)| id.clone())
        .ok_or_else(|| "采集已结束".into())
}
async fn restore_selection(window: tauri::WebviewWindow, capture_id: u64) -> Result<(), String> {
    let view = window.clone();
    let (tx, rx) = mpsc::channel();
    window
        .run_on_main_thread(move || {
            let restored = (|| {
                if super::window::active_capture() != Some(capture_id) {
                    return Ok(());
                }
                let hwnd = view.hwnd().map_err(|e| e.to_string())?;
                crate::win32::capture_activation::conceal_view(hwnd)?;
                crate::win32::scroll_panel::restore(hwnd);
                view.set_fullscreen(false).map_err(|e| e.to_string())?;
                view.set_fullscreen(true).map_err(|e| e.to_string())?;
                super::window::restore_viewport(&view)
            })();
            let _ = tx.send(restored);
        })
        .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || rx.recv_timeout(Duration::from_secs(2)))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())??;
    if let Err(error) = super::window::activate(window.clone(), capture_id).await {
        super::window::dismiss(window, capture_id).await?;
        return Err(error);
    }
    Ok(())
}
struct PanelTransition {
    window: tauri::WebviewWindow,
    snapshot: Option<crate::win32::scroll_panel_snapshot::Snapshot>,
}
impl Drop for PanelTransition {
    fn drop(&mut self) {
        if let Some(snapshot) = self.snapshot.take() {
            let _ = self.window.run_on_main_thread(move || snapshot.close());
        }
    }
}
async fn clip_panel(
    window: tauri::WebviewWindow,
    rect: [i32; 4],
    capture_id: u64,
) -> Result<PanelTransition, String> {
    let (tx, rx) = mpsc::channel();
    let view = window.clone();
    window
        .run_on_main_thread(move || {
            let result = (|| {
                if super::window::active_capture() != Some(capture_id) {
                    return Err("截图会话已结束".into());
                }
                let hwnd = view.hwnd().map_err(|e| e.to_string())?;
                // GDI honors capture exclusion. The island is already hidden, so include
                // the panel briefly to preserve its own pixels across the resize.
                crate::win32::desktop_duplication::exclude_from_capture(hwnd, false);
                crate::win32::desktop_duplication::wait_for_compositor();
                let snapshot = crate::win32::scroll_panel_snapshot::Snapshot::open(hwnd, rect);
                crate::win32::scroll_panel::exclude_capture(hwnd);
                let transition = PanelTransition {
                    window: view.clone(),
                    snapshot: Some(snapshot?),
                };
                crate::win32::scroll_panel::clip(hwnd, rect)?;
                // Keep the painted WebView viewport and panel layout intact. Only its
                // parent shrinks; translating the child preserves the same ready frame.
                let origin = view.inner_position().map_err(|e| e.to_string())?;
                let size = view.inner_size().map_err(|e| e.to_string())?;
                let webview: &tauri::Webview = view.as_ref();
                webview.set_auto_resize(false).map_err(|e| e.to_string())?;
                view.set_fullscreen(false).map_err(|e| e.to_string())?;
                crate::win32::scroll_panel::place(hwnd, rect)?;
                // Wry's primary-view WM_SIZE handler runs even when auto-resize is off.
                // Restore the existing viewport after that handler, in this same UI turn.
                webview
                    .set_bounds(tauri::Rect {
                        position: tauri::PhysicalPosition::new(
                            origin.x - rect[0],
                            origin.y - rect[1],
                        )
                        .into(),
                        size: size.into(),
                    })
                    .map_err(|e| e.to_string())?;
                crate::win32::scroll_panel::clip_client(hwnd, rect[2], rect[3])?;
                Ok(transition)
            })();
            let _ = tx.send(result);
        })
        .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        rx.recv_timeout(Duration::from_secs(2))
            .map_err(|e| e.to_string())?
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub(crate) async fn screenshot_scroll_panel(
    window: tauri::WebviewWindow,
    rect: [i32; 4],
) -> Result<(), String> {
    if window.label() != "screenshot" {
        return Err("无效的截图窗口".into());
    }
    active_id()?;
    let id = super::window::active_capture().ok_or("截图会话已结束")?;
    if !fits_display(rect, super::window::screen_bounds(&window)?) {
        return Err("控制面板超出当前显示器".into());
    }
    clip_panel(window, rect, id).await.map(drop)
}

fn fits_display(rect: [i32; 4], bounds: [i64; 4]) -> bool {
    let [x, y, width, height] = rect.map(i64::from);
    let [left, top, screen_width, screen_height] = bounds;
    width > 0
        && height > 0
        && x >= left
        && y >= top
        && x + width <= left + screen_width
        && y + height <= top + screen_height
}

fn scroll_point(
    region: (i32, i32, i32, i32),
    [x, y]: [i32; 2],
    panel: Option<[i32; 4]>,
) -> Option<(i32, i32)> {
    let (left, top, right, bottom) = region;
    let x = x.clamp(left, right - 1);
    let y = y.clamp(top, bottom - 1);
    let Some([px, py, w, h]) = panel else {
        return Some((x, y));
    };
    let outside = |cx, cy| cx < px || cx >= px + w || cy < py || cy >= py + h;
    if outside(x, y) {
        return Some((x, y));
    }
    // When auto-scroll begins under a dragged panel, choose the closest usable
    // source pixel without sending a wheel message to the controller itself.
    [(px - 1, y), (px + w, y), (x, py - 1), (x, py + h)]
        .into_iter()
        .filter(|&(cx, cy)| cx >= left && cx < right && cy >= top && cy < bottom)
        .min_by_key(|&(cx, cy)| cx.abs_diff(x).saturating_add(cy.abs_diff(y)))
}

#[cfg(test)]
mod tests {
    use super::scroll_point;

    #[test]
    fn scrolling_targets_the_original_pointer_unless_the_panel_occludes_it() {
        let region = (-200, 20, 500, 540);
        let panel = Some([-60, 100, 220, 300]);
        assert_eq!(scroll_point(region, [-70, 250], panel), Some((-70, 250)));
        assert_eq!(scroll_point(region, [-48, 250], panel), Some((-61, 250)));
        assert_eq!(
            scroll_point(region, [0, 200], Some([-200, 20, 700, 520])),
            None
        );
    }
}
