use super::{cache, check_space, qualify};
use crate::win32::recording::export;
use std::{fs, fs::OpenOptions, path::{Component, Path, PathBuf}, sync::{Arc, Mutex}};
use tauri::{AppHandle, Manager, WebviewWindow};

struct Finished {
    id: u64,
    draft: cache::Draft,
    elapsed_ms: u64,
    suggested_name: String,
    export: Mutex<ExportState>,
}

static LAST: Mutex<Option<Arc<Finished>>> = Mutex::new(None);

pub(super) fn register(id: u64, draft: cache::Draft, elapsed_ms: u64) -> bool {
    let Ok(mut last) = LAST.lock() else { return false };
    if super::super::window::active_capture() != Some(id) { return false; }
    let suggested_name = chrono::Local::now().format("FlyIsland_%Y-%m-%d_%H-%M-%S").to_string();
    *last = Some(Arc::new(Finished { id, draft, elapsed_ms, suggested_name, export: Mutex::new(ExportState::default()) }));
    true
}

fn take(id: u64) -> Option<Arc<Finished>> {
    let mut last = LAST.lock().ok()?;
    if last.as_ref()?.id == id { last.take() } else { None }
}

pub(in crate::screenshot) fn discard(app: &AppHandle, id: u64) {
    if let Some(item) = take(id) {
        let _ = app.asset_protocol_scope().forbid_file(item.draft.video());
    }
}

fn finished(window: &WebviewWindow, id: u64) -> Result<Arc<Finished>, String> {
    qualify(window, id)?;
    LAST.lock().map_err(|error| error.to_string())?.as_ref().filter(|value| value.id == id).cloned()
        .ok_or_else(|| "This recording is no longer available.".into())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Preview { path: String, suggested_name: String }

#[tauri::command]
pub(crate) fn screenshot_recording_preview(window: WebviewWindow, id: u64) -> Result<Preview, String> {
    let item = finished(&window, id)?;
    let path = item.draft.video();
    window.asset_protocol_scope().allow_file(&path).map_err(|error| error.to_string())?;
    Ok(Preview { path: path.to_string_lossy().into_owned(), suggested_name: item.suggested_name.clone() })
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Deserialize)]
pub(crate) struct Gif { width: u32, fps: u32, #[serde(default)] format: Option<AnimationFormat> }

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum AnimationFormat { Gif, Apng }

impl Gif {
    fn extension(self) -> &'static str {
        match self.format.unwrap_or(AnimationFormat::Gif) { AnimationFormat::Gif => "gif", AnimationFormat::Apng => "apng" }
    }
    fn is_apng(self) -> bool { matches!(self.format, Some(AnimationFormat::Apng)) }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Clip { from_ms: u64, to_ms: u64, gif: Option<Gif> }

#[derive(Default)]
struct ExportState { rendered: Option<Clip>, copied: Option<(Clip, PathBuf)>, saved: bool }

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CopyResult { path: String, shelved: bool }

#[tauri::command]
pub(crate) async fn screenshot_recording_export(window: WebviewWindow, id: u64, from_ms: u64, to_ms: u64,
    gif: Option<Gif>, target: PathBuf) -> Result<String, String>
{
    let item = finished(&window, id)?;
    let app = window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let clip = Clip { from_ms, to_ms, gif };
        run(&item, clip, &target)?;
        discard(&app, id);
        Ok(target.to_string_lossy().into_owned())
    }).await.map_err(|error| error.to_string())?
}

#[tauri::command]
pub(crate) async fn screenshot_recording_copy(window: WebviewWindow, id: u64, from_ms: u64, to_ms: u64,
    gif: Option<Gif>, add_to_shelf: bool) -> Result<CopyResult, String>
{
    let item = finished(&window, id)?;
    let app = window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let clip = Clip { from_ms, to_ms, gif };
        let staged = stage_clip(&app, &item, clip)?;
        let path_string = staged.to_string_lossy().into_owned();
        write_clipboard_file(&path_string)?;
        let shelved = if add_to_shelf {
            crate::file_shelf::add_paths_and_notify(&app, vec![path_string.clone()])?;
            true
        } else {
            false
        };
        cache::prune_unshelved_staged(&app, &staged);
        Ok(CopyResult { path: path_string, shelved })
    }).await.map_err(|error| error.to_string())?
}

fn validate_clip(item: &Finished, clip: Clip) -> Result<(), String> {
    if clip.to_ms <= clip.from_ms || clip.to_ms > item.elapsed_ms.saturating_add(1000) {
        return Err("Choose a valid start and end time.".into());
    }
    if let Some(gif) = clip.gif {
        if clip.to_ms - clip.from_ms > 15_000 || !matches!(gif.width, 320 | 480 | 640 | 960) || !matches!(gif.fps, 6 | 10 | 15) {
            return Err("Animated clips must be up to 15 seconds at a supported size and frame rate.".into());
        }
    }
    Ok(())
}

fn validate_target(item: &Finished, clip: Clip, target: &Path) -> Result<(), String> {
    let extension = clip.gif.map_or("mp4", Gif::extension);
    if !target.is_absolute() || target.components().any(|part| matches!(part, Component::ParentDir))
        || !target.extension().and_then(|ext| ext.to_str()).is_some_and(|ext| ext.eq_ignore_ascii_case(extension))
    {
        return Err(format!("Choose a complete .{extension} save path."));
    }
    let parent = target.parent().ok_or("The save folder is unavailable.")?;
    let parent = fs::canonicalize(parent).map_err(|error| format!("The save folder is unavailable: {error}"))?;
    let root = item.draft.folder().parent().ok_or("The recording cache is unavailable.")?;
    if parent.starts_with(fs::canonicalize(root).map_err(|error| error.to_string())?) {
        return Err("Choose a save folder outside the temporary recording cache.".into());
    }
    Ok(())
}

fn prepare_source(item: &Finished, state: &mut ExportState, clip: Clip) -> Result<PathBuf, String> {
    let video = item.draft.video();
    if clip.gif.is_none() && clip.from_ms == 0 && clip.to_ms.saturating_add(1) >= item.elapsed_ms {
        return Ok(video);
    }
    let prepared = item.draft.clip(clip.gif.map(Gif::extension));
    if state.rendered != Some(clip) {
        if !check_space(item.draft.folder())? { return Err("Trimming needs at least 512 MB of free cache space.".into()); }
        state.rendered = None;
        let _ = fs::remove_file(&prepared);
        let file = OpenOptions::new().write(true).create_new(true).open(&prepared)
            .map_err(|error| format!("Cannot create temporary clip: {error}"))?;
        let result = if let Some(gif) = clip.gif {
            if gif.is_apng() {
                export::apng(&video, file, clip.from_ms, clip.to_ms, gif.width, gif.fps)
            } else {
                export::gif(&video, file, clip.from_ms, clip.to_ms, gif.width, gif.fps)
            }
        } else {
            drop(file);
            export::trim(&video, &prepared, clip.from_ms, clip.to_ms)
        };
        if let Err(error) = result {
            let _ = fs::remove_file(&prepared);
            return Err(error);
        }
        state.rendered = Some(clip);
    }
    Ok(prepared)
}

fn stage_clip(app: &AppHandle, item: &Finished, clip: Clip) -> Result<PathBuf, String> {
    let mut state = item.export.try_lock().map_err(|_| "An export is already running.")?;
    if state.saved { return Err("This recording has already been saved.".into()); }
    validate_clip(item, clip)?;
    if let Some((previous, path)) = &state.copied {
        if *previous == clip && path.is_file() {
            return Ok(path.clone());
        }
    }
    let source = prepare_source(item, &mut state, clip)?;
    let extension = clip.gif.map_or("mp4", Gif::extension);
    let staged = cache::stage_file(app, &source, &item.suggested_name, extension)?;
    state.copied = Some((clip, staged.clone()));
    Ok(staged)
}

fn write_clipboard_file(path: &str) -> Result<(), String> {
    let paths = [path];
    let _clipboard = clipboard_win::Clipboard::new_attempts(10)
        .map_err(|error| format!("Failed to open the clipboard: {error}"))?;
    clipboard_win::raw::set_file_list_with(&paths, clipboard_win::options::DoClear)
        .map_err(|error| format!("Failed to copy the recording: {error}"))
}

fn run(item: &Finished, clip: Clip, target: &Path) -> Result<(), String> {
    let mut state = item.export.try_lock().map_err(|_| "A save is already running.")?;
    if state.saved { return Err("This recording has already been saved.".into()); }
    validate_clip(item, clip)?;
    validate_target(item, clip, target)?;
    let source = prepare_source(item, &mut state, clip)?;
    cache::commit_file(&source, target)?;
    state.saved = true;
    Ok(())
}
