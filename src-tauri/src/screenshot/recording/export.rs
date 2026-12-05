use super::{check_space, qualify};
use crate::win32::recording::export;
use std::{fs, fs::OpenOptions, path::PathBuf, sync::Mutex};
use tauri::{Manager, WebviewWindow};

#[derive(Clone)]
struct Finished {
    id: u64,
    path: PathBuf,
    elapsed_ms: u64,
}

static LAST: Mutex<Option<Finished>> = Mutex::new(None);
static EXPORTING: Mutex<()> = Mutex::new(());

pub(super) fn register(id: u64, path: PathBuf, elapsed_ms: u64) {
    if let Ok(mut last) = LAST.lock() { *last = Some(Finished { id, path, elapsed_ms }); }
}

fn finished(window: &WebviewWindow, id: u64) -> Result<Finished, String> {
    qualify(window, id)?;
    LAST.lock().map_err(|error| error.to_string())?.as_ref().filter(|value| value.id == id).cloned()
        .ok_or_else(|| "This recording is no longer available.".into())
}

#[tauri::command]
pub(crate) fn screenshot_recording_preview(window: WebviewWindow, id: u64) -> Result<String, String> {
    let item = finished(&window, id)?;
    window.asset_protocol_scope().allow_file(&item.path).map_err(|error| error.to_string())?;
    Ok(item.path.to_string_lossy().into_owned())
}

#[derive(serde::Deserialize)]
pub(crate) struct Gif { width: u32, fps: u32 }

#[tauri::command]
pub(crate) async fn screenshot_recording_export(window: WebviewWindow, id: u64, from_ms: u64, to_ms: u64, gif: Option<Gif>) -> Result<String, String> {
    let item = finished(&window, id)?;
    tauri::async_runtime::spawn_blocking(move || run(item, from_ms, to_ms, gif))
        .await.map_err(|error| error.to_string())?
}

fn run(item: Finished, from_ms: u64, to_ms: u64, gif: Option<Gif>) -> Result<String, String> {
    let _lease = EXPORTING.try_lock().map_err(|_| "An export is already running.")?;
    if to_ms <= from_ms || to_ms > item.elapsed_ms.saturating_add(1000) {
        return Err("Choose a valid start and end time.".into());
    }
    if let Some(options) = gif.as_ref() {
        if to_ms - from_ms > 15_000 || !matches!(options.width, 320 | 480 | 640 | 960) || !matches!(options.fps, 6 | 10 | 15) {
            return Err("GIF must be a clip up to 15 seconds at a supported size and frame rate.".into());
        }
    }
    let folder = item.path.parent().ok_or("The recording directory is unavailable.")?;
    if !check_space(folder)? { return Err("Export needs at least 512 MB of free disk space.".into()); }
    let name = item.path.file_stem().ok_or("The recording has no file name.")?.to_string_lossy();
    let time = chrono::Local::now().format("%H-%M-%S-%3f");
    let out = if gif.is_some() { folder.join(format!("{name}_{time}.gif")) } else { folder.join(format!("{name}_trim_{time}.mp4")) };
    let file = OpenOptions::new().write(true).create_new(true).open(&out)
        .map_err(|error| format!("Cannot create export: {error}"))?;
    let result = if let Some(gif) = gif {
        export::gif(&item.path, file, from_ms, to_ms, gif.width, gif.fps)
    } else {
        drop(file);
        export::trim(&item.path, &out, from_ms, to_ms)
    };
    if let Err(error) = result {
        let _ = fs::remove_file(&out);
        return Err(error);
    }
    Ok(out.to_string_lossy().into_owned())
}
