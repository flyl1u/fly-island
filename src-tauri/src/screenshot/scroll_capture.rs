use super::{capture::ScreenRect, document_store as store, scroll_match::{self, Match}, window};
use crate::win32::{screenshot_region, scroll_input};
use image::RgbaImage;
use std::{sync::{mpsc, Mutex}, time::{Duration, Instant}};
use tauri::{Emitter, Manager};

const PROGRESS_EVENT: &str = "screenshot-scroll-progress";
const DOCUMENT_PREFIX: &str = "screenshot-document-";
/// How soon the next frame is taken after one is sampled, while the wheel is turning: twice as
/// fast as it used to be, because at 60 ms a brisk scroll moved further between two frames than
/// `scroll_match` can align, and every missed frame also threw away the reference the next one
/// needed.
const FAST_INTERVAL: Duration = Duration::from_millis(30);
const IDLE_INTERVAL: Duration = Duration::from_millis(250);
/// How long after the last wheel event sampling stays fast. Longer than a frame, so a pause
/// between two flicks does not drop back to the idle rate in the middle of the same scroll.
const WHEEL_WINDOW: Duration = Duration::from_millis(1500);
/// How long to keep listening once the user finishes. Its own number: it is a grace period for
/// trailing wheel events, not a frame interval, and halving it with FAST_INTERVAL would cut the
/// last scroll short.
const FINISH_GRACE: Duration = Duration::from_millis(120);

#[derive(Clone, Copy, PartialEq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Action { Edit, Save, Cancel, Complete }

enum Command { Wheel(i32, Instant), Finish(Action) }

struct Active {
    capture_id: u64,
    document_id: Option<String>,
    send: mpsc::Sender<Command>,
}
static ACTIVE: Mutex<Option<Active>> = Mutex::new(None);

struct Lease;
impl Lease {
    fn acquire(capture_id: u64, send: mpsc::Sender<Command>) -> Result<Self, String> {
        let mut active = ACTIVE.lock().map_err(|error| error.to_string())?;
        if active.is_some() { return Err("已有长截图正在进行".into()); }
        *active = Some(Active { capture_id, document_id: None, send });
        Ok(Self)
    }
}
impl Drop for Lease {
    fn drop(&mut self) {
        if let Ok(mut active) = ACTIVE.lock() { *active = None; }
    }
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Progress {
    capture_id: u64,
    width: u32,
    height: u64,
    revision: u64,
    previews: Vec<store::Tile>,
}

fn progress(document: &store::Document, capture_id: u64) -> Progress {
    let info = document.info();
    Progress { capture_id, width: info.width, height: info.height, revision: document.revision,
        previews: info.tiles.into_iter().map(|mut tile| {
            tile.path = tile.path.replace("/capture-", "/preview-");
            tile
        }).collect() }
}

fn frame([left, top, right, bottom]: [i32; 4]) -> Result<RgbaImage, String> {
    let (width, height, bytes) = super::capture::capture_screen((left, top, right, bottom))?;
    RgbaImage::from_raw(width, height, bytes).ok_or_else(|| "抓屏像素数量不一致".into())
}

fn set_hole(view: &tauri::WebviewWindow, capture_id: u64, hole: Option<[i32; 4]>) -> Result<(), String> {
    let (send, receive) = mpsc::sync_channel(1);
    let overlay = view.clone();
    view.run_on_main_thread(move || {
        let result = (|| {
            if window::active_capture() != Some(capture_id) { return Err("截图会话已结束".into()); }
            let handle = overlay.hwnd().map_err(|error| error.to_string())?;
            if let Some(rect) = hole { screenshot_region::cut(handle, rect) } else { screenshot_region::restore(handle) }
        })();
        let _ = send.send(result);
    }).map_err(|error| error.to_string())?;
    receive.recv().map_err(|error| error.to_string())?
}

#[tauri::command]
pub(crate) async fn screenshot_scroll_start(
    overlay: tauri::WebviewWindow, capture_id: u64, rect: [i32; 4], annotations: String,
) -> Result<Progress, String> {
    super::runtime::require_enabled()?;
    if overlay.label() != window::WINDOW_LABEL { return Err("无效的截图窗口".into()); }
    if window::active_capture() != Some(capture_id) { return Err("截图会话已结束".into()); }
    let [left, top, width, height] = rect;
    if width < 4 || height < 40 { return Err("请选择至少 4 × 40 像素的滚动区域".into()); }
    let right = left.checked_add(width).ok_or("选区无效")?;
    let bottom = top.checked_add(height).ok_or("选区无效")?;
    let region = [left, top, right, bottom];
    let [screen_x, screen_y, screen_width, screen_height] = window::screen_bounds(&overlay)?;
    if i64::from(left) < screen_x || i64::from(top) < screen_y || i64::from(right) > screen_x + screen_width
        || i64::from(bottom) > screen_y + screen_height {
        return Err("选区超出当前显示器".into());
    }

    let (send, receive) = mpsc::channel();
    let lease = Lease::acquire(capture_id, send.clone())?;
    tauri::async_runtime::spawn_blocking(move || {
        let observer = scroll_input::observe(region, move |event| {
            let command = match event {
                scroll_input::Signal::Wheel(delta) => Command::Wheel(delta, Instant::now()),
                scroll_input::Signal::Cancel => Command::Finish(Action::Cancel),
            };
            let _ = send.send(command);
        })?;
        set_hole(&overlay, capture_id, Some(region))?;
        let app = overlay.app_handle().clone();
        let started = (|| {
            crate::win32::desktop_duplication::wait_for_compositor();
            let initial = frame(region)?;
            super::runtime::require_enabled()?;
            if window::active_capture() != Some(capture_id) { return Err("截图会话已结束".into()); }
            let shared = store::create(&app, &initial, annotations)?;
            let (id, snapshot) = {
                let doc = shared.lock().map_err(|error| error.to_string())?;
                (doc.id.clone(), progress(&doc, capture_id))
            };
            if let Ok(mut active) = ACTIVE.lock() {
                if let Some(active) = active.as_mut() { active.document_id = Some(id.clone()); }
            }
            Ok((id, shared, initial, snapshot))
        })();
        let (id, shared, initial, snapshot) = match started {
            Ok(started) => started,
            Err(error) => {
                if set_hole(&overlay, capture_id, None).is_err() && window::active_capture() == Some(capture_id) {
                    let _ = tauri::async_runtime::block_on(window::dismiss(overlay, capture_id));
                }
                return Err(error);
            }
        };
        std::thread::spawn(move || {
            let mut action = run(&app, &shared, initial, region, capture_id, receive);
            drop(observer);
            if matches!(action, Ok(Action::Complete)) && super::runtime::enabled() {
                action = copy_document(&shared).map(|()| Action::Complete);
            }
            let hidden = tauri::async_runtime::block_on(window::dismiss(overlay, capture_id));
            drop(lease);
            let result = hidden.and(action).and_then(|action| match action {
                Action::Cancel | Action::Complete => Ok(false),
                _ if !super::runtime::enabled() => Ok(false),
                Action::Edit | Action::Save => open_document(&app, &id, (region[0], region[1], region[2], region[3])).map(|()| true),
            });
            if !matches!(result, Ok(true)) { store::remove(&id); }
            if let Err(error) = result {
                use tauri_plugin_dialog::DialogExt;
                app.dialog().message(error).title("Fly Island")
                    .kind(tauri_plugin_dialog::MessageDialogKind::Error).show(|_| {});
            }
        });
        Ok(snapshot)
    }).await.map_err(|error| error.to_string())?
}

fn copy_document(shared: &store::Shared) -> Result<(), String> {
    let doc = shared.lock().map_err(|error| error.to_string())?;
    let path = super::document_export::original_png(&doc)?;
    let png = std::fs::read(path).map_err(|error| error.to_string())?;
    super::capture::copy_png_to_clipboard(&png)
}

fn run(
    app: &tauri::AppHandle, shared: &store::Shared, mut previous: RgbaImage, region: [i32; 4],
    capture_id: u64, receive: mpsc::Receiver<Command>,
) -> Result<Action, String> {
    let anchor = previous.width() / 2;
    let mut wheel: Option<(i32, Instant)> = None;
    let mut last_frame = Instant::now();
    let action = loop {
        if window::active_capture() != Some(capture_id) || !super::runtime::enabled() { return Ok(Action::Cancel); }
        let hint = wheel.filter(|(_, at)| at.elapsed() < WHEEL_WINDOW).map_or(0, |(delta, _)| -delta.signum());
        let interval = if hint == 0 { IDLE_INTERVAL } else { FAST_INTERVAL };
        let wait = interval.saturating_sub(last_frame.elapsed());
        if !wait.is_zero() {
            match receive.recv_timeout(wait) {
                Ok(Command::Wheel(delta, at)) => { wheel = Some((delta, at)); continue; }
                Ok(Command::Finish(action)) => break action,
                Err(mpsc::RecvTimeoutError::Disconnected) => return Ok(Action::Cancel),
                Err(mpsc::RecvTimeoutError::Timeout) => {}
            }
        }
        let mut finished = None;
        loop {
            match receive.try_recv() {
                Ok(Command::Wheel(delta, at)) => { wheel = Some((delta, at)); }
                Ok(Command::Finish(action)) => { finished = Some(action); break; }
                Err(mpsc::TryRecvError::Disconnected) => return Ok(Action::Cancel),
                Err(mpsc::TryRecvError::Empty) => break,
            }
        }
        if let Some(action) = finished { break action; }
        let hint = wheel.filter(|(_, at)| at.elapsed() < WHEEL_WINDOW).map_or(0, |(delta, _)| -delta.signum());
        last_frame = Instant::now();
        let mut doc = shared.lock().map_err(|error| error.to_string())?;
        if sample(&mut doc, &mut previous, frame(region), hint, anchor)? {
            let _ = app.emit_to(window::WINDOW_LABEL, PROGRESS_EVENT, progress(&doc, capture_id));
        }
    };
    if action == Action::Cancel { return Ok(action); }
    let deadline = Instant::now() + FINISH_GRACE;
    while let Ok(command) = receive.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
        if matches!(command, Command::Finish(Action::Cancel)) { return Ok(Action::Cancel); }
        if Instant::now() >= deadline { break; }
    }
    if window::active_capture() != Some(capture_id) || !super::runtime::enabled() { return Ok(Action::Cancel); }
    let mut doc = shared.lock().map_err(|error| error.to_string())?;
    sample(&mut doc, &mut previous, frame(region), 0, anchor)?;
    doc.finish_static()?;
    doc.live = false;
    doc.view = if action == Action::Save { "save" } else { "edit" }.into();
    Ok(action)
}

fn sample(
    doc: &mut store::Document, previous: &mut RgbaImage, current: Result<RgbaImage, String>, hint: i32, anchor: u32,
) -> Result<bool, String> {
    let current = match current {
        Ok(current) => current,
        Err(error) => { doc.status = error; return Ok(false); }
    };
    let Match::Shift(shift) = scroll_match::register_at(previous, &current, hint, None, anchor) else { return Ok(false); };
    doc.observe_motion(previous, &current, anchor, shift);
    let changed = doc.append(&current, shift)?;
    *previous = current;
    doc.status.clear();
    Ok(changed)
}

/// Default logical size for the long screenshot editor/preview window: occupy most (~88%) of the
/// monitor's usable work area height without ever exceeding it on small or high-DPI screens.
fn document_window_size(work_width: f64, work_height: f64) -> (f64, f64) {
    let margin = 24.0;
    let max_width = (work_width - margin).max(work_width.min(180.0));
    let max_height = (work_height - margin).max(work_height.min(200.0));
    let width = 1100.0_f64.min(max_width);
    let height = (work_height * 0.88).min(max_height).max(work_height.min(200.0));
    (width, height)
}

fn open_document(app: &tauri::AppHandle, id: &str, region: ScreenRect) -> Result<(), String> {
    let (send, receive) = mpsc::sync_channel(1);
    let handle = app.clone();
    let label = format!("{DOCUMENT_PREFIX}{id}");
    app.run_on_main_thread(move || {
        let result = (|| {
            super::runtime::require_enabled()?;
            let monitor = handle.monitor_from_point(f64::from(region.0), f64::from(region.1)).map_err(|error| error.to_string())?;
            let (width, height, position) = monitor.map_or((1100.0, 900.0, None), |display| {
                let scale = display.scale_factor().max(0.1);
                let area = display.work_area();
                let (width, height) = document_window_size(f64::from(area.size.width) / scale, f64::from(area.size.height) / scale);
                let offset = |available: u32, length: f64| ((f64::from(available) - length * scale) / 2.0).max(0.0) as i32;
                let pos = tauri::PhysicalPosition::new(
                    area.position.x + offset(area.size.width, width),
                    area.position.y + offset(area.size.height, height),
                );
                (width, height, Some(pos))
            });
            let mut builder = tauri::WebviewWindowBuilder::new(&handle, &label, tauri::WebviewUrl::App("index.html?window=screenshot-document".into()))
                .title("Fly Island").inner_size(width, height).min_inner_size(180.0, 200.0).decorations(false)
                .always_on_top(true).skip_taskbar(true);
            if position.is_none() { builder = builder.center(); }
            let window = builder.build().map_err(|error| error.to_string())?;
            if let Some(pos) = position { let _ = window.set_position(pos); }
            Ok(())
        })();
        let _ = send.send(result);
    }).map_err(|error| error.to_string())?;
    receive.recv_timeout(Duration::from_secs(10)).map_err(|error| error.to_string())?
}

#[tauri::command]
pub(crate) fn screenshot_scroll_control(overlay: tauri::WebviewWindow, capture_id: u64, action: Action) -> Result<(), String> {
    if overlay.label() != window::WINDOW_LABEL { return Err("无效的截图窗口".into()); }
    let active = ACTIVE.lock().map_err(|error| error.to_string())?;
    let session = active.as_ref().filter(|session| session.capture_id == capture_id && window::active_capture() == Some(capture_id)).ok_or("采集已结束")?;
    session.send.send(Command::Finish(action)).map_err(|error| error.to_string())
}

pub(super) fn cancel(capture_id: u64) -> bool {
    ACTIVE.lock().is_ok_and(|active| active.as_ref().is_some_and(|session| {
        session.capture_id == capture_id && session.send.send(Command::Finish(Action::Cancel)).is_ok()
    }))
}

pub(super) fn active_id() -> Result<String, String> {
    ACTIVE.lock().map_err(|error| error.to_string())?.as_ref()
        .filter(|session| window::active_capture() == Some(session.capture_id))
        .and_then(|session| session.document_id.clone()).ok_or_else(|| "采集已结束".into())
}

pub(super) fn owns_window(label: &str) -> bool { label.starts_with(DOCUMENT_PREFIX) }

pub(crate) fn destroyed(label: &str) {
    if let Some(id) = label.strip_prefix(DOCUMENT_PREFIX) { store::remove(id); }
}

#[cfg(test)]
#[path = "scroll_flow_tests.rs"]
mod tests;
