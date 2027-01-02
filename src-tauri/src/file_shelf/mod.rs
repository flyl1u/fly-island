//! File shelf: files dropped on the island, kept as path references (never copied)
//! so they can be dragged out, copied, opened or shown in Explorer later.

mod availability;
mod store;
#[cfg(test)]
mod tests;
mod thumbnail;

use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU64, Ordering},
        mpsc, Mutex, MutexGuard, OnceLock, PoisonError,
    },
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

const CHANGED_EVENT: &str = "file-shelf-changed";

use crate::win32;
use availability::{Availability, Presence};
use store::*;
use crate::file_icons::FileIcons;
pub(crate) use thumbnail::png_data_url;
use thumbnail::Thumbnails;


static FILE_SHELF: OnceLock<FileShelfService> = OnceLock::new();

static NEXT_ID: AtomicU64 = AtomicU64::new(0);

/// One stored entry. Mirrored by `FileShelfItem` in src/features/file-shelf/api.ts.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileShelfItem {
    id: String,
    path: String,
    name: String,
    #[serde(default)]
    is_dir: bool,
    /// Bytes for a file; 0 for a folder, whose contents are not walked.
    #[serde(default)]
    size: u64,
    #[serde(default)]
    added_at: i64,
    /// Kept at the top, and never removed by auto cleanup or the entry cap.
    #[serde(default)]
    pinned: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileShelfEntry {
    #[serde(flatten)]
    item: FileShelfItem,
    /// The path no longer exists (moved, renamed or deleted). Worked out on each
    /// snapshot, never stored.
    missing: bool,
    /// Its drive or network share did not answer, so whether it exists is unknown.
    unreachable: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileShelfSnapshot {
    items: Vec<FileShelfEntry>,
}

struct FileShelfService {
    path: PathBuf,
    staged_dir: Option<PathBuf>,
    items: Mutex<Vec<FileShelfItem>>,
    options: Mutex<FileShelfOptions>,
    availability: Availability,
    thumbnails: Thumbnails,
    icons: FileIcons,
}

impl FileShelfService {
    fn items(&self) -> MutexGuard<'_, Vec<FileShelfItem>> {
        self.items.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn options(&self) -> FileShelfOptions {
        *self.options.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Applies `change` and the cleanup options, saves the result when it differs and
    /// only then keeps it in memory. Every read goes through here too, so entries
    /// age out and missing files drop off without any other trigger.
    fn update(
        &self,
        change: impl FnOnce(Vec<FileShelfItem>) -> Vec<FileShelfItem>,
    ) -> Result<FileShelfSnapshot, String> {
        let options = self.options();
        // Checked before taking the list lock: a slow volume may take a moment.
        let paths: Vec<String> = self.items().iter().map(|item| item.path.clone()).collect();
        let known = self.availability.check(&paths);
        let presence = |path: &str| {
            known.get(path).copied().unwrap_or_else(|| {
                // Just added, so on a volume that answered a moment ago.
                if Path::new(path).exists() {
                    Presence::Present
                } else {
                    Presence::Missing
                }
            })
        };
        let mut items = self.items();
        let next = prune(change(items.clone()), options, current_unix_millis(), presence);
        let removed_paths = if next != *items {
            save_items(&self.path, &next)?;
            let kept: HashSet<String> = next.iter().map(|item| path_key(&item.path)).collect();
            let removed: Vec<String> = items
                .iter()
                .filter(|item| !kept.contains(&path_key(&item.path)))
                .map(|item| item.path.clone())
                .collect();
            *items = next;
            removed
        } else {
            Vec::new()
        };
        let snapshot = snapshot_of(&items, presence);
        drop(items);
        if let Some(staged_dir) = &self.staged_dir {
            for path in removed_paths {
                crate::screenshot::recording::cache::remove_staged_if_unreferenced_dir(
                    staged_dir,
                    Path::new(&path),
                );
            }
        }
        Ok(snapshot)
    }

    fn path_of(&self, id: &str) -> Result<String, String> {
        self.items()
            .iter()
            .find(|item| item.id == id)
            .map(|item| item.path.clone())
            .ok_or_else(|| "This item is no longer on the shelf.".to_string())
    }

    /// The path of `id` and whether it is a folder.
    fn kind_of(&self, id: &str) -> Result<(String, bool), String> {
        self.items()
            .iter()
            .find(|item| item.id == id)
            .map(|item| (item.path.clone(), item.is_dir))
            .ok_or_else(|| "This item is no longer on the shelf.".to_string())
    }

    /// Paths of `ids` that still exist, in shelf order. Only paths already on the
    /// shelf are ever handed to the shell.
    fn existing_paths(&self, ids: &[String]) -> Result<Vec<String>, String> {
        let paths: Vec<String> = self
            .items()
            .iter()
            .filter(|item| ids.contains(&item.id))
            .map(|item| item.path.clone())
            .filter(|path| Path::new(path).exists())
            .collect();
        if paths.is_empty() {
            return Err("These files no longer exist.".to_string());
        }
        Ok(paths)
    }
}

fn snapshot_of(items: &[FileShelfItem], presence: impl Fn(&str) -> Presence) -> FileShelfSnapshot {
    FileShelfSnapshot {
        items: items
            .iter()
            .map(|item| {
                let presence = presence(&item.path);
                FileShelfEntry {
                    missing: presence == Presence::Missing,
                    unreachable: presence == Presence::Unreachable,
                    item: item.clone(),
                }
            })
            .collect(),
    }
}

pub fn init(app: &AppHandle) -> Result<(), String> {
    if FILE_SHELF.get().is_some() {
        return Ok(());
    }
    let path = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Failed to resolve app data directory: {error}"))?
        .join(FILE_SHELF_FILE_NAME);
    let items = Mutex::new(load_items(&path));
    let staged_dir = crate::screenshot::recording::cache::staged_root(app).ok();
    let _ = FILE_SHELF.set(FileShelfService {
        path,
        staged_dir,
        items,
        options: Mutex::new(FileShelfOptions::default()),
        availability: Availability::default(),
        thumbnails: Thumbnails::default(),
        icons: FileIcons::default(),
    });
    Ok(())
}

/// Paths currently on the shelf, normalized for case-insensitive Windows comparisons.
/// Returns `None` if the shelf has not initialized yet so cleanup never deletes live files.
pub(crate) fn referenced_path_keys() -> Option<HashSet<String>> {
    FILE_SHELF
        .get()
        .map(|service| service.items().iter().map(|item| path_key(&item.path)).collect())
}

/// Adds paths from another backend module (e.g. copied screen recordings) and tells the island to refresh.
pub(crate) fn add_paths_and_notify(app: &AppHandle, paths: Vec<String>) -> Result<(), String> {
    let now = current_unix_millis();
    let added: Vec<FileShelfItem> = paths.iter().filter_map(|path| describe(path, now)).collect();
    if added.is_empty() {
        return Err("The staged file is no longer available.".to_string());
    }
    let service = service()?;
    let max_items = service.options().max_items;
    service.update(|items| insert_items(items, added, max_items))?;
    let _ = app.emit(CHANGED_EVENT, ());
    Ok(())
}

fn service() -> Result<&'static FileShelfService, String> {
    FILE_SHELF
        .get()
        .ok_or_else(|| "The file shelf is not initialized.".to_string())
}

fn current_unix_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as i64)
        .unwrap_or_default()
}

/// A new entry for an existing absolute path; `None` for anything else.
fn describe(path: &str, now: i64) -> Option<FileShelfItem> {
    let file_path = Path::new(path);
    if !file_path.is_absolute() {
        return None;
    }
    let metadata = fs::metadata(file_path).ok()?;
    let name = file_path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string());
    let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
    Some(FileShelfItem {
        id: format!("{now:x}-{id:x}"),
        path: path.to_string(),
        name,
        is_dir: metadata.is_dir(),
        size: if metadata.is_dir() { 0 } else { metadata.len() },
        added_at: now,
        pinned: false,
    })
}

#[tauri::command]
pub async fn get_file_shelf() -> Result<FileShelfSnapshot, String> {
    service()?.update(|items| items)
}

/// Takes the cleanup options from the settings page and applies them at once.
#[tauri::command]
pub async fn set_file_shelf_options(
    options: FileShelfOptions,
) -> Result<FileShelfSnapshot, String> {
    let service = service()?;
    *service.options.lock().unwrap_or_else(PoisonError::into_inner) = options.normalized();
    service.update(|items| items)
}

#[tauri::command]
pub async fn add_file_shelf_paths(paths: Vec<String>) -> Result<FileShelfSnapshot, String> {
    let now = current_unix_millis();
    let added: Vec<FileShelfItem> = paths.iter().filter_map(|path| describe(path, now)).collect();
    let service = service()?;
    let max_items = service.options().max_items;
    service.update(|items| insert_items(items, added, max_items))
}

/// The short note a new user finds on the shelf, so the page is not empty on first launch:
/// written once by the page, in the user's language, under the app data folder, then shelved
/// like any dropped file. Only the file name's last part is used, always as a .txt file.
#[tauri::command]
pub async fn add_file_shelf_welcome(
    app: AppHandle,
    file_name: String,
    content: String,
) -> Result<FileShelfSnapshot, String> {
    let stem = Path::new(file_name.trim())
        .file_stem()
        .map(|stem| stem.to_string_lossy().into_owned())
        .filter(|stem| !stem.trim().is_empty())
        .unwrap_or_else(|| "welcome".to_string());
    let folder = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Failed to resolve app data directory: {error}"))?
        .join("welcome");
    fs::create_dir_all(&folder).map_err(|error| format!("Failed to create the welcome folder: {error}"))?;
    let path = folder.join(format!("{stem}.txt"));
    // A BOM so Notepad on older Windows opens the Chinese text as UTF-8.
    fs::write(&path, format!("\u{feff}{content}")).map_err(|error| format!("Failed to write the welcome note: {error}"))?;
    add_file_shelf_paths(vec![path.to_string_lossy().into_owned()]).await
}

#[tauri::command]
pub async fn remove_file_shelf_items(ids: Vec<String>) -> Result<FileShelfSnapshot, String> {
    service()?.update(|mut items| {
        items.retain(|item| !ids.contains(&item.id));
        items
    })
}

#[tauri::command]
pub async fn toggle_file_shelf_pin(id: String) -> Result<FileShelfSnapshot, String> {
    service()?.update(|mut items| {
        if let Some(item) = items.iter_mut().find(|item| item.id == id) {
            item.pinned = !item.pinned;
        }
        items
    })
}

/// A small PNG data URL previewing an image entry; `None` for other files or when the
/// image cannot be read. Decoding runs off the async runtime's threads.
#[tauri::command]
pub async fn get_file_shelf_thumbnail(id: String) -> Result<Option<String>, String> {
    let path = service()?.path_of(&id)?;
    if !thumbnail::is_previewable(&path) {
        return Ok(None);
    }
    tauri::async_runtime::spawn_blocking(move || {
        service().map(|service| service.thumbnails.preview(&path))
    })
    .await
    .map_err(|error| format!("Failed to preview {error}"))?
}

/// Explorer's icon for the entry, as a PNG data URL. `available` is false for an entry the
/// island marks missing or unreachable, so only its type's icon is used.
#[tauri::command]
pub async fn get_file_shelf_icon(id: String, available: bool) -> Result<Option<String>, String> {
    let (path, is_dir) = service()?.kind_of(&id)?;
    tauri::async_runtime::spawn_blocking(move || {
        service().map(|service| service.icons.icon(&path, is_dir, available))
    })
    .await
    .map_err(|error| format!("Failed to get the icon {error}"))?
}

#[tauri::command]
pub async fn clear_file_shelf() -> Result<FileShelfSnapshot, String> {
    service()?.update(|_| Vec::new())
}

fn is_clipboard_image(path: &str) -> bool {
    std::path::Path::new(path).extension().and_then(|ext| ext.to_str())
        .is_some_and(|ext| matches!(ext.to_ascii_lowercase().as_str(), "png" | "jpg" | "jpeg" | "bmp" | "webp" | "gif"))
}

/// Puts files on the clipboard ready for Ctrl+V. A single image is copied as picture data so
/// chat boxes and editors paste it inline; everything else is copied like Explorer's Copy.
#[tauri::command]
pub async fn copy_file_shelf_items(ids: Vec<String>) -> Result<(), String> {
    let paths = service()?.existing_paths(&ids)?;
    if paths.len() == 1 && is_clipboard_image(&paths[0]) {
        let path = paths[0].clone();
        let decoded = tauri::async_runtime::spawn_blocking(move || image::open(path).map(|img| img.to_rgba8()).ok())
            .await.map_err(|error| format!("Failed to decode image: {error}"))?;
        if let Some(pixels) = decoded {
            let (width, height) = pixels.dimensions();
            let mut clipboard = arboard::Clipboard::new()
                .map_err(|error| format!("Failed to open the clipboard: {error}"))?;
            clipboard.set_image(arboard::ImageData {
                width: width as usize, height: height as usize,
                bytes: std::borrow::Cow::from(pixels.into_raw()),
            }).map_err(|error| format!("Failed to copy the image: {error}"))?;
            return Ok(());
        }
    }
    let _clipboard = clipboard_win::Clipboard::new_attempts(10)
        .map_err(|error| format!("Failed to open the clipboard: {error}"))?;
    clipboard_win::raw::set_file_list_with(&paths, clipboard_win::options::DoClear)
        .map_err(|error| format!("Failed to copy the files: {error}"))
}

#[tauri::command]
pub async fn open_file_shelf_item(id: String) -> Result<(), String> {
    let path = service()?.path_of(&id)?;
    tauri_plugin_opener::open_path(&path, None::<&str>)
        .map_err(|error| format!("Failed to open {path}: {error}"))
}

#[tauri::command]
pub async fn reveal_file_shelf_item(id: String) -> Result<(), String> {
    let path = service()?.path_of(&id)?;
    tauri_plugin_opener::reveal_item_in_dir(&path)
        .map_err(|error| format!("Failed to show {path} in its folder: {error}"))
}

/// Drags the files out of the island; resolves once they are dropped or the drag
/// is cancelled, with a fresh snapshot (a Shift-drag may have moved them). With
/// `remove_after`, entries a target accepted leave the shelf.
#[tauri::command]
pub async fn start_file_shelf_drag(
    window: WebviewWindow,
    ids: Vec<String>,
    remove_after: bool,
) -> Result<FileShelfSnapshot, String> {
    let paths = service()?.existing_paths(&ids)?;
    let (sender, receiver) = mpsc::channel();
    let target = window.clone();
    // The OLE drag loop has to run on the window's UI thread.
    window
        .run_on_main_thread(move || {
            let result = target
                .hwnd()
                .map_err(|error| error.to_string())
                .and_then(|hwnd| win32::ole::drag_files(hwnd, &paths));
            let _ = sender.send(result);
        })
        .map_err(|error| format!("Failed to start the drag: {error}"))?;
    let outcome = tauri::async_runtime::spawn_blocking(move || receiver.recv())
        .await
        .map_err(|error| format!("Failed to finish the drag: {error}"))?
        .map_err(|_| "The drag ended unexpectedly.".to_string())??;
    let dropped = outcome != win32::ole::DragOutcome::None;
    service()?.update(|mut items| {
        if remove_after && dropped {
            items.retain(|item| !ids.contains(&item.id));
        }
        items
    })
}

/// This module's Tauri commands. `lib.rs` chains every module's list into one
/// `generate_handler!`, so adding a command only touches this file.
macro_rules! tauri_commands {
    ($next:ident [$($done:tt)*] $($rest:tt)*) => {
        $next!([$($done)*
            crate::file_shelf::get_file_shelf,
            crate::file_shelf::set_file_shelf_options,
            crate::file_shelf::add_file_shelf_paths,
            crate::file_shelf::add_file_shelf_welcome,
            crate::file_shelf::remove_file_shelf_items,
            crate::file_shelf::toggle_file_shelf_pin,
            crate::file_shelf::get_file_shelf_thumbnail,
            crate::file_shelf::get_file_shelf_icon,
            crate::file_shelf::clear_file_shelf,
            crate::file_shelf::copy_file_shelf_items,
            crate::file_shelf::open_file_shelf_item,
            crate::file_shelf::reveal_file_shelf_item,
            crate::file_shelf::start_file_shelf_drag,
        ] $($rest)*)
    };
}
pub(crate) use tauri_commands;
