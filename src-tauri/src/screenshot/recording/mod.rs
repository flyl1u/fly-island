//! Recording has its own lifetime and stores only fixed-size capture buffers in memory.
pub(crate) mod options;
mod worker;
pub(crate) mod export;
pub(crate) use options::{Codec, Geometry};

use std::{
    fs,
    path::{Path, PathBuf},
    sync::{mpsc, Mutex},
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use windows::Win32::Foundation::RECT;

use crate::win32::recording::{self as native, audio, encoder};

const STATUS_EVENT: &str = "screenshot-recording-status";
const MINIMUM_FREE: u64 = 512 * 1024 * 1024;

#[derive(Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Control { Pause, Resume, Stop }

struct Active { id: u64, send: mpsc::SyncSender<Control> }
static ACTIVE: Mutex<Option<Active>> = Mutex::new(None);
static ENABLED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

pub(super) fn enabled() -> bool { ENABLED.load(std::sync::atomic::Ordering::Acquire) }
pub(super) fn set_enabled(enabled: bool) {
    ENABLED.store(enabled, std::sync::atomic::Ordering::Release);
    if !enabled { stop_active(); }
}

pub(super) fn stop_active() -> bool {
    if let Ok(active) = ACTIVE.lock() {
        if let Some(active) = active.as_ref() {
            let _ = active.send.try_send(Control::Stop);
            return true;
        }
    }
    false
}

fn publish(app: &AppHandle, id: u64, snapshot: Snapshot) {
    let _ = app.emit_to(super::window::WINDOW_LABEL, STATUS_EVENT, Status { id, snapshot });
}

#[derive(Debug, Clone, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Snapshot {
    phase: &'static str,
    elapsed_ms: u64,
    system_peak: u16,
    microphone_peak: u16,
    frames: u64,
    dropped: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    reason: Option<String>,
}

#[derive(Clone, serde::Serialize)]
struct Status { id: u64, #[serde(flatten)] snapshot: Snapshot }

#[derive(serde::Serialize)]
pub(crate) struct Devices { hevc: bool, microphones: Vec<audio::Microphone>, folder: String }

fn destination(folder: Option<PathBuf>) -> Result<PathBuf, String> {
    let folder = folder.or_else(crate::win32::known_folder::videos).ok_or("Windows Videos folder is unavailable.")?;
    if !folder.is_absolute() || folder.components().any(|part| matches!(part, std::path::Component::ParentDir)) {
        return Err("Choose an absolute recording folder.".into());
    }
    Ok(folder)
}

fn qualify(overlay: &WebviewWindow, capture_id: u64) -> Result<(), String> {
    if overlay.label() != super::window::WINDOW_LABEL || super::window::active_capture() != Some(capture_id) {
        return Err("The capture session has ended.".into());
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn screenshot_recording_devices() -> Result<Devices, String> {
    super::runtime::require_enabled()?;
    tauri::async_runtime::spawn_blocking(|| Ok(Devices {
        hevc: encoder::hevc_available().unwrap_or(false),
        microphones: audio::microphones().unwrap_or_default(),
        folder: destination(None)?.to_string_lossy().into_owned(),
    })).await.map_err(|error| error.to_string())?
}

#[tauri::command]
pub(crate) async fn screenshot_recording_clip(window: WebviewWindow, id: u64, panel: Option<[i32; 4]>) -> Result<(), String> {
    qualify(&window, id)?;
    let (send, receive) = mpsc::sync_channel(1);
    let overlay = window.clone();
    window.run_on_main_thread(move || {
        let result = qualify(&overlay, id).and_then(|()| {
            let hwnd = overlay.hwnd().map_err(|error| error.to_string())?;
            match panel {
                Some(panel) => {
                    let [x, y, w, h] = super::window::screen_bounds(&overlay)?;
                    let [a, b, c, d] = panel.map(i64::from);
                    if a < x || b < y || c > x + w || d > y + h || c <= a || d <= b {
                        return Err("The recording panel is outside the display.".into());
                    }
                    crate::win32::recording::exclude_window(hwnd)?;
                    crate::win32::screenshot_region::keep(hwnd, panel)
                }
                None => {
                    crate::win32::screenshot_region::restore(hwnd)?;
                    super::hotkey::set_escape(true);
                    Ok(())
                }
            }
        });
        let _ = send.send(result);
    }).map_err(|error| error.to_string())?;
    tauri::async_runtime::spawn_blocking(move || receive.recv_timeout(Duration::from_secs(3)))
        .await.map_err(|error| error.to_string())?.map_err(|error| error.to_string())?
}

#[tauri::command]
pub(crate) async fn screenshot_recording_start(window: WebviewWindow, id: u64, options: options::Options) -> Result<(), String> {
    super::runtime::require_enabled()?;
    if !enabled() { return Err("Enable screen recording in the screenshot plugin settings.".into()); }
    qualify(&window, id)?;
    let bounds = super::window::screen_bounds(&window)?;
    let geometry = options.geometry(bounds)?;
    let [x, y, w, h] = bounds;
    let monitor = RECT { left: x as i32, top: y as i32, right: (x + w) as i32, bottom: (y + h) as i32 };
    let (send, receive) = mpsc::sync_channel(4);
    {
        let mut active = ACTIVE.lock().map_err(|error| error.to_string())?;
        if active.is_some() { return Err("A recording is already running.".into()); }
        *active = Some(Active { id, send });
    }
    let app = window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let result = worker::run(&app, id, monitor, geometry, options, receive);
        if let Ok(mut active) = ACTIVE.lock() { *active = None; }
        let snapshot = result.unwrap_or_else(|reason| Snapshot { phase: "error", reason: Some(reason), ..Default::default() });
        publish(&app, id, snapshot);
    });
    super::hotkey::set_escape(false);
    super::window::return_recording_focus(&window);
    Ok(())
}

#[tauri::command]
pub(crate) fn screenshot_recording_control(window: WebviewWindow, id: u64, action: Control) -> Result<(), String> {
    qualify(&window, id)?;
    let active = ACTIVE.lock().map_err(|error| error.to_string())?;
    active.as_ref().filter(|active| active.id == id).ok_or("The recording has already ended.")?
        .send.try_send(action).map_err(|error| error.to_string())
}

fn check_space(folder: &Path) -> Result<bool, String> {
    native::available_space(folder).map(|bytes| bytes >= MINIMUM_FREE)
        .map_err(|error| format!("Cannot check free recording space: {error}"))
}

fn paths(folder: &Path) -> Result<(PathBuf, PathBuf), String> {
    fs::create_dir_all(folder).map_err(|error| format!("Cannot open the recording folder: {error}"))?;
    if !check_space(folder)? { return Err("Recording needs at least 512 MB of free space.".into()); }
    let name = format!("FlyIsland_{}", chrono::Local::now().format("%Y-%m-%d_%H-%M-%S-%3f"));
    Ok((folder.join(format!("{name}.partial.mp4")), folder.join(format!("{name}.mp4"))))
}
