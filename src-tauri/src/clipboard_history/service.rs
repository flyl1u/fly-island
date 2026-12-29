//! History service, clipboard reads and writes, and the clipboard listener window.

use arboard::{Clipboard, ImageData};
use image::{ImageReader, RgbaImage};
use std::{borrow::Cow, fs, path::Path, thread, time::Duration};
use tauri::Emitter;

use super::hotkey::{request_hotkey_refresh, HOTKEY_EVENT};
use super::location::PendingCopies;
use super::store::{
    create_item_id, encode_png, hash_bytes, make_thumbnail, preview_text, write_history_file,
    PersistedClipboardHistory, MAX_IMAGE_PNG_BYTES,
};
use super::{
    current_unix_millis, service, ClipboardHistoryImage, ClipboardHistoryItem,
    ClipboardHistoryItemKind, ClipboardHistoryService, ClipboardHistorySettings,
    ClipboardHistorySnapshot, ClipboardHistoryState, HISTORY_CHANGED_EVENT,
    MAX_NOTE_CHARACTERS, SHORT_DUPLICATE_WINDOW_MS,
};
use crate::win32;

const CLIPBOARD_WRITE_RETRY_ATTEMPTS: usize = 8;

const CLIPBOARD_WRITE_RETRY_DELAY: Duration = Duration::from_millis(35);

/// Short-lived codes should be pasteable without becoming persistent history items.
pub(crate) fn copy_transient_text(text: &str) -> Result<(), String> {
    if let Ok(service) = service() {
        // The capture worker uses the same hash and lock; it cannot insert the write
        // before we mark it as already captured. Preserve the previous hash on failure.
        let mut state = service.state.lock().map_err(|error| error.to_string())?;
        write_clipboard_text(text)?;
        state.last_capture_hash = Some(hash_bytes([b"text:", text.as_bytes()].concat().as_slice()));
        Ok(())
    } else {
        write_clipboard_text(text)
    }
}

enum ClipboardCapture {
    Text {
        hash: String,
        text: String,
        preview: String,
    },
    Image {
        hash: String,
        width: usize,
        height: usize,
        rgba: Vec<u8>,
        files: Option<Vec<String>>,
    },
    Files {
        hash: String,
        paths: Vec<String>,
    },
}

fn promote_item(
    state: &mut ClipboardHistoryState,
    index: usize,
    now: i64,
    persist: impl FnOnce(&ClipboardHistoryState) -> Result<(), String>,
) -> Result<(), String> {
    let mut item = state.items.remove(index);
    let previous = std::mem::replace(&mut item.copied_at, now);
    state.items.insert(0, item);
    persist(state).inspect_err(|_| {
        let mut item = state.items.remove(0);
        item.copied_at = previous;
        state.items.insert(index, item);
    })
}

// A failed save leaves the old history on disk. Keep its images and undo
// only the removals, avoiding a copy of the entire history on every capture.
fn persist_with_limit(
    state: &mut ClipboardHistoryState,
    persist: impl FnOnce(&ClipboardHistoryState) -> Result<(), String>,
) -> Result<Vec<ClipboardHistoryItem>, String> {
    let mut removed = Vec::new();
    while state.items.len() > state.settings.max_items {
        let index = state.items.iter().rposition(|item| !item.favorite).unwrap_or(state.items.len() - 1);
        removed.push((index, state.items.remove(index)));
    }
    if let Err(error) = persist(state) {
        for (index, item) in removed.into_iter().rev() {
            state.items.insert(index, item);
        }
        return Err(error);
    }
    Ok(removed.into_iter().map(|(_, item)| item).collect())
}

impl ClipboardHistoryService {
    pub(super) fn snapshot(&self) -> Result<ClipboardHistorySnapshot, String> {
        let state = self.state.lock().map_err(|error| error.to_string())?;
        Ok(Self::snapshot_locked(&state))
    }

    pub(super) fn set_settings(
        &self,
        settings: ClipboardHistorySettings,
    ) -> Result<ClipboardHistorySnapshot, String> {
        let mut state = self.state.lock().map_err(|error| error.to_string())?;
        let previous = std::mem::replace(&mut state.settings, settings.normalized());
        let evicted = self.persist_limited(&mut state, None).inspect_err(|_| {
            state.settings = previous;
        })?;
        let snapshot = Self::snapshot_locked(&state);
        drop(state);

        self.cleanup_staged_files(&evicted);
        self.emit_changed();
        request_hotkey_refresh();
        super::listener::wake_polling();
        Ok(snapshot)
    }

    pub(super) fn is_enabled(&self) -> bool {
        self.state.lock().is_ok_and(|state| state.settings.enabled)
    }

    pub(super) fn copy_item(&self, id: &str) -> Result<ClipboardHistorySnapshot, String> {
        let item = {
            let state = self.state.lock().map_err(|error| error.to_string())?;
            state
                .items
                .iter()
                .find(|item| item.id == id)
                .cloned()
                .ok_or_else(|| "Clipboard history item was not found.".to_string())?
        };

        match item.kind {
            // Files still on disk go back as files; any that moved fall back to their paths.
            ClipboardHistoryItemKind::Text if item.files.as_ref().is_some_and(|files| {
                !files.is_empty() && files.iter().all(|path| std::path::Path::new(path).exists())
            }) => {
                write_clipboard_files(item.files.as_deref().unwrap_or_default())?;
            }
            ClipboardHistoryItemKind::Text => {
                let text = item
                    .text
                    .clone()
                    .ok_or_else(|| "Clipboard text item has no text.".to_string())?;
                write_clipboard_text(&text)?;
            }
            ClipboardHistoryItemKind::Image => {
                let image = item
                    .image
                    .as_ref()
                    .ok_or_else(|| "Clipboard image item has no image.".to_string())?;
                let rgba = image::open(&image.original_path)
                    .map_err(|error| format!("Failed to load clipboard image: {error}"))?
                    .to_rgba8();
                let files = item.files.as_deref().filter(|files| {
                    image_file_list_is_valid(files)
                });
                if let Some(files) = files {
                    write_clipboard_image_with_files(
                        rgba.width() as usize,
                        rgba.height() as usize,
                        &rgba,
                        files,
                    )?;
                } else {
                    write_clipboard_image(rgba.width() as usize, rgba.height() as usize, &rgba)?;
                }
            }
        }

        let mut state = self.state.lock().map_err(|error| error.to_string())?;
        state.last_capture_hash = Some(item.hash.clone());
        if let Some(index) = state
            .items
            .iter()
            .position(|history_item| history_item.hash == item.hash)
        {
            promote_item(&mut state, index, current_unix_millis(), |next| self.persist_locked(next))?;
        }
        let snapshot = Self::snapshot_locked(&state);
        drop(state);

        self.emit_changed();
        Ok(snapshot)
    }

    pub(super) fn toggle_favorite(&self, id: &str) -> Result<ClipboardHistorySnapshot, String> {
        let mut state = self.state.lock().map_err(|error| error.to_string())?;
        let index = state
            .items
            .iter()
            .position(|item| item.id == id)
            .ok_or_else(|| "Clipboard history item was not found.".to_string())?;
        let previous = state.items[index].favorite;
        state.items[index].favorite = !previous;
        self.persist_locked(&state).inspect_err(|_| state.items[index].favorite = previous)?;
        let snapshot = Self::snapshot_locked(&state);
        drop(state);

        self.emit_changed();
        Ok(snapshot)
    }

    pub(super) fn set_note(
        &self,
        id: &str,
        note: &str,
    ) -> Result<ClipboardHistorySnapshot, String> {
        let mut state = self.state.lock().map_err(|error| error.to_string())?;
        let index = state
            .items
            .iter()
            .position(|item| item.id == id)
            .ok_or_else(|| "Clipboard history item was not found.".to_string())?;
        let note = note.trim().chars().take(MAX_NOTE_CHARACTERS).collect();
        let previous = std::mem::replace(&mut state.items[index].note, note);
        self.persist_locked(&state).inspect_err(|_| state.items[index].note = previous)?;
        let snapshot = Self::snapshot_locked(&state);
        drop(state);

        self.emit_changed();
        Ok(snapshot)
    }

    pub(super) fn delete_item(&self, id: &str) -> Result<ClipboardHistorySnapshot, String> {
        let mut state = self.state.lock().map_err(|error| error.to_string())?;
        let mut removed_paths = Vec::new();
        if let Some(index) = state.items.iter().position(|item| item.id == id) {
            // Files go only once the history no longer lists the item, as in delete_items.
            let item = state.items.remove(index);
            if let Err(error) = self.persist_locked(&state) {
                state.items.insert(index, item);
                return Err(error);
            }
            self.remove_item_files(&item);
            if let Some(files) = item.files {
                removed_paths.extend(files);
            }
        }
        let snapshot = Self::snapshot_locked(&state);
        drop(state);

        self.cleanup_staged_files(&removed_paths);
        self.emit_changed();
        Ok(snapshot)
    }

    pub(super) fn clear(&self) -> Result<ClipboardHistorySnapshot, String> {
        let mut state = self.state.lock().map_err(|error| error.to_string())?;
        // Files go only once the history no longer lists the items, as in delete_items.
        let original = std::mem::take(&mut state.items);
        let (kept, removed): (Vec<_>, Vec<_>) = original.iter().cloned().partition(|item| item.favorite);
        state.items = kept;
        if let Err(error) = self.persist_locked(&state) {
            state.items = original;
            return Err(error);
        }
        let mut removed_paths = Vec::new();
        for item in &removed {
            self.remove_item_files(item);
            if let Some(files) = &item.files {
                removed_paths.extend(files.iter().cloned());
            }
        }
        let snapshot = Self::snapshot_locked(&state);
        drop(state);

        self.cleanup_staged_files(&removed_paths);
        self.emit_changed();
        Ok(snapshot)
    }

    pub(super) fn delete_items(&self, ids: &[String]) -> Result<ClipboardHistorySnapshot, String> {
        let mut state = self.state.lock().map_err(|error| error.to_string())?;
        let original_order: Vec<String> = state.items.iter().map(|item| item.id.clone()).collect();
        let removed = super::selection::take_selected(&mut state.items, ids);
        if removed.is_empty() {
            return Ok(Self::snapshot_locked(&state));
        }
        if let Err(error) = self.persist_locked(&state) {
            state.items.extend(removed);
            state.items.sort_by_key(|item| original_order.iter().position(|id| id == &item.id));
            return Err(error);
        }
        let mut removed_paths = Vec::new();
        for item in removed {
            self.remove_item_files(&item);
            if let Some(files) = item.files {
                removed_paths.extend(files);
            }
        }
        let snapshot = Self::snapshot_locked(&state);
        drop(state);
        self.cleanup_staged_files(&removed_paths);
        self.emit_changed();
        Ok(snapshot)
    }
    pub(super) fn drag_paths(&self, id: &str) -> Result<Vec<String>, String> {
        let state = self.state.lock().map_err(|error| error.to_string())?;
        super::image_access::drag_paths_for(&self.image_dir(), &state.items, id)
    }
    pub(super) fn read_image(&self, id: &str) -> Result<String, String> {
        let path = self.image_field(id, |image| image.original_path.clone())?;
        super::image_access::read_image(&self.image_dir(), &path)
    }
    /// The list's thumbnail, read on demand; one older history kept inline is returned as is.
    pub(super) fn read_thumbnail(&self, id: &str) -> Result<String, String> {
        let (path, inline) = self.image_field(id, |image| (image.thumbnail_path.clone(), image.thumbnail_data_url.clone()))?;
        match inline {
            Some(data_url) => Ok(data_url),
            None => super::image_access::read_image(&self.image_dir(), &path),
        }
    }

    fn image_field<T>(&self, id: &str, field: impl FnOnce(&ClipboardHistoryImage) -> T) -> Result<T, String> {
        let state = self.state.lock().map_err(|error| error.to_string())?;
        state.items.iter().find(|item| item.id == id).and_then(|item| item.image.as_ref())
            .map(field)
            .ok_or_else(|| "Clipboard image was not found.".to_string())
    }

    pub(super) fn persist(&self) -> Result<(), String> {
        let state = self.state.lock().map_err(|error| error.to_string())?;
        self.persist_locked(&state)
    }

    pub(super) fn capture_current_clipboard(&self) {
        let settings = match self.state.lock() {
            Ok(state) => state.settings.clone(),
            Err(error) => {
                eprintln!("failed to lock clipboard history state: {error}");
                return;
            }
        };

        if !settings.enabled {
            return;
        }

        let capture = match read_clipboard_capture(settings.capture_images) {
            Ok(Some(capture)) => capture,
            Ok(None) => return,
            Err(error) => {
                eprintln!("failed to read clipboard: {error}");
                return;
            }
        };

        if let Err(error) = self.insert_capture(capture) {
            eprintln!("failed to store clipboard history item: {error}");
        }
    }
    fn insert_capture(&self, capture: ClipboardCapture) -> Result<(), String> {
        let now = current_unix_millis();
        let hash = capture.hash().to_string();
        let mut state = self.state.lock().map_err(|error| error.to_string())?;

        if state.last_capture_hash.as_deref() == Some(hash.as_str()) {
            return Ok(());
        }
        if let Some(first) = state.items.first() {
            if first.hash == hash
                && now.saturating_sub(first.copied_at) <= SHORT_DUPLICATE_WINDOW_MS
            {
                state.last_capture_hash = Some(hash);
                return Ok(());
            }
        }

        if let Some(index) = state.items.iter().position(|item| item.hash == hash) {
            promote_item(&mut state, index, now, |next| self.persist_locked(next))?;
            state.last_capture_hash = Some(hash);
            drop(state);
            self.emit_changed();
            return Ok(());
        }
        let mut pending = PendingCopies::default();
        let item = match capture {
            ClipboardCapture::Text {
                hash,
                text,
                preview,
            } => ClipboardHistoryItem {
                id: create_item_id(now, &hash),
                kind: ClipboardHistoryItemKind::Text,
                hash,
                created_at: now,
                copied_at: now,
                favorite: false,
                note: String::new(),
                preview,
                text: Some(text),
                image: None,
                files: None,
            },
            ClipboardCapture::Files { hash, paths } => ClipboardHistoryItem {
                id: create_item_id(now, &hash),
                kind: ClipboardHistoryItemKind::Text,
                hash,
                created_at: now,
                copied_at: now,
                favorite: false,
                note: String::new(),
                preview: files_preview(&paths),
                text: Some(paths.join("
")),
                image: None,
                files: Some(paths),
            },
            ClipboardCapture::Image {
                hash,
                width,
                height,
                rgba,
                files,
            } => {
                let pixels = RgbaImage::from_raw(width as u32, height as u32, rgba)
                    .ok_or_else(|| "Clipboard image data is invalid.".to_string())?;
                let image = self.persist_image(&hash, &pixels, &mut pending)?;
                ClipboardHistoryItem {
                    id: create_item_id(now, &hash),
                    kind: ClipboardHistoryItemKind::Image,
                    hash,
                    created_at: now,
                    copied_at: now,
                    favorite: false,
                    note: String::new(),
                    preview: format!("{width} × {height}"),
                    text: None,
                    image: Some(image),
                    files,
                }
            }
        };
        state.items.insert(0, item);
        let evicted = self.persist_limited(&mut state, Some(pending)).inspect_err(|_| {
            state.items.remove(0);
        })?;
        state.last_capture_hash = Some(hash);
        drop(state);

        self.cleanup_staged_files(&evicted);
        self.emit_changed();
        Ok(())
    }
    fn persist_image(
        &self,
        hash: &str,
        pixels: &RgbaImage,
        pending: &mut PendingCopies,
    ) -> Result<ClipboardHistoryImage, String> {
        let original_bytes = encode_png(pixels)?;

        if original_bytes.len() > MAX_IMAGE_PNG_BYTES {
            return Err("Clipboard image is larger than the history limit.".to_string());
        }

        let thumbnail = make_thumbnail(pixels);
        let thumbnail_bytes = encode_png(&thumbnail)?;
        let safe_hash = hash.chars().take(24).collect::<String>();
        let image_dir = self.image_dir();
        let original_path = image_dir.join(format!("{safe_hash}.png"));
        let thumbnail_path = image_dir.join(format!("{safe_hash}-thumb.png"));

        pending.stage_capture(&original_bytes, &original_path)
            .map_err(|error| format!("Failed to write clipboard image: {error}"))?;
        pending.stage_capture(&thumbnail_bytes, &thumbnail_path)
            .map_err(|error| format!("Failed to write clipboard image thumbnail: {error}"))?;

        Ok(ClipboardHistoryImage {
            width: pixels.width() as usize,
            height: pixels.height() as usize,
            byte_size: original_bytes.len() as u64,
            original_path: original_path.to_string_lossy().to_string(),
            thumbnail_path: thumbnail_path.to_string_lossy().to_string(),
            thumbnail_data_url: None,
        })
    }

    fn persist_limited(&self, state: &mut ClipboardHistoryState, pending: Option<PendingCopies>) -> Result<Vec<String>, String> {
        let inserted = pending.as_ref().and_then(|_| state.items.first()).map(|item| item.id.clone());
        let removed = persist_with_limit(state, |next| self.persist_locked(next))?;
        // When all older rows are favorites the new row itself may be evicted.
        // Roll back only the files created for it, never an identical reused file.
        if let Some(pending) = pending {
            if state.items.first().map(|item| &item.id) == inserted.as_ref() {
                pending.commit();
            }
        }
        let mut evicted_paths = Vec::new();
        for item in removed {
            if inserted.as_ref() != Some(&item.id) && !state.items.iter().any(|kept| kept.hash == item.hash) {
                self.remove_item_files(&item);
            }
            if let Some(files) = item.files {
                evicted_paths.extend(files);
            }
        }
        Ok(evicted_paths)
    }

    /// Called after releasing `self.state`: deletes staged screen recordings only if neither the
    /// file shelf, clipboard history, nor the live Windows clipboard still references them.
    fn cleanup_staged_files(&self, paths: &[String]) {
        for path in paths {
            crate::screenshot::recording::cache::remove_staged_if_unreferenced(
                &self.app,
                Path::new(path),
            );
        }
    }

    fn persist_locked(&self, state: &ClipboardHistoryState) -> Result<(), String> {
        let history = PersistedClipboardHistory {
            settings: state.settings.clone(),
            items: state.items.clone(),
        };
        let content = serde_json::to_string_pretty(&history)
            .map_err(|error| format!("Failed to serialize clipboard history: {error}"))?;
        write_history_file(&self.history_path(), &content)
            .map_err(|error| format!("Failed to write clipboard history: {error}"))
    }

    fn remove_item_files(&self, item: &ClipboardHistoryItem) {
        if let Some(image) = &item.image {
            let image_dir = self.image_dir();
            for path in [&image.original_path, &image.thumbnail_path] {
                if let Ok(path) = super::image_access::managed_path(&image_dir, path) {
                    let _ = fs::remove_file(path);
                }
            }
        }
    }

    fn snapshot_locked(state: &ClipboardHistoryState) -> ClipboardHistorySnapshot {
        ClipboardHistorySnapshot {
            settings: state.settings.clone(),
            items: state.items.clone(),
        }
    }

    /// Called after the state lock is released.
    fn emit_changed(&self) {
        let _ = self.app.emit(HISTORY_CHANGED_EVENT, ());
    }

    pub(super) fn emit_shortcut(&self) {
        // Only the main frontend routes this event, using its saved presentation setting.
        let _ = self.app.emit(HOTKEY_EVENT, ());
    }
}

impl ClipboardCapture {
    fn hash(&self) -> &str {
        match self {
            Self::Text { hash, .. } | Self::Image { hash, .. } | Self::Files { hash, .. } => hash,
        }
    }
}

fn read_clipboard_capture(capture_images: bool) -> Result<Option<ClipboardCapture>, String> {
    let mut clipboard = Clipboard::new().map_err(|error| error.to_string())?;

    // Files first: Explorer puts only CF_HDROP, but some programs add paths alongside image data.
    if let Ok(files) = clipboard.get().file_list() {
        let paths: Vec<String> = files.iter().map(|path| path.to_string_lossy().to_string()).filter(|path| !path.is_empty()).collect();
        if !paths.is_empty() {
            if let Some(capture) = capture_image_files(&mut clipboard, &paths, capture_images) {
                return Ok(Some(capture));
            }
            let hash = hash_file_paths(&paths);
            return Ok(Some(ClipboardCapture::Files { hash, paths }));
        }
    }

    if let Ok(text) = clipboard.get_text() {
        if !text.trim().is_empty() {
            let hash = hash_bytes([b"text:", text.as_bytes()].concat().as_slice());
            return Ok(Some(ClipboardCapture::Text {
                hash,
                preview: preview_text(&text),
                text,
            }));
        }
    }

    if capture_images {
        if let Some(image) = clipboard.get_image().ok().or_else(win32::clipboard::read_bitmap) {
            let mut hash_input = Vec::with_capacity(16 + image.bytes.len());
            hash_input.extend_from_slice(&image.width.to_le_bytes());
            hash_input.extend_from_slice(&image.height.to_le_bytes());
            hash_input.extend_from_slice(&image.bytes);
            let hash = hash_bytes(&hash_input);

            return Ok(Some(ClipboardCapture::Image {
                hash,
                width: image.width,
                height: image.height,
                rgba: image.bytes.into_owned(),
                files: None,
            }));
        }
    }

    Ok(None)
}

const IMAGE_FILE_EXTENSIONS: [&str; 6] = ["png", "jpg", "jpeg", "gif", "webp", "bmp"];

fn hash_file_paths(paths: &[String]) -> String {
    hash_bytes([b"files:", paths.join("\r\n").as_bytes()].concat().as_slice())
}

/// A file-list capture is shown as an image only when it is one bounded image file: several
/// files would show one picture for all of them, so they stay a file item.
fn image_file_list_is_valid(paths: &[String]) -> bool {
    paths.len() == 1
        && paths.iter().all(|path| {
            let path = Path::new(path);
            let Some(extension) = path.extension().and_then(|extension| extension.to_str()) else {
                return false;
            };
            let is_image_extension = IMAGE_FILE_EXTENSIONS
                .iter()
                .any(|allowed| extension.eq_ignore_ascii_case(allowed));
            is_image_extension
                && fs::metadata(path).is_ok_and(|metadata| {
                    metadata.is_file() && metadata.len() <= MAX_IMAGE_PNG_BYTES as u64
                })
        })
}

fn capture_image_files(
    clipboard: &mut Clipboard,
    paths: &[String],
    capture_images: bool,
) -> Option<ClipboardCapture> {
    if !capture_images || !image_file_list_is_valid(paths) {
        return None;
    }

    let image = clipboard
        .get()
        .image()
        .ok()
        .map(|image| (image.width, image.height, image.bytes.into_owned()))
        .or_else(|| load_image_file(paths.first()?));
    let (width, height, rgba) = image?;

    Some(ClipboardCapture::Image {
        hash: hash_file_paths(paths),
        width,
        height,
        rgba,
        files: Some(paths.to_vec()),
    })
}

fn load_image_file(path: &str) -> Option<(usize, usize, Vec<u8>)> {
    let image = ImageReader::open(path).ok()?.decode().ok()?.to_rgba8();
    Some((image.width() as usize, image.height() as usize, image.into_raw()))
}

fn write_clipboard_text(text: &str) -> Result<(), String> {
    retry_clipboard_write("set clipboard text", || {
        Clipboard::new()
            .map_err(|error| format!("Failed to open clipboard: {error}"))?
            .set_text(text.to_owned())
            .map_err(|error| format!("Failed to set clipboard text: {error}"))
    })
}

fn write_clipboard_files(paths: &[String]) -> Result<(), String> {
    let paths: Vec<std::path::PathBuf> = paths.iter().map(std::path::PathBuf::from).collect();
    retry_clipboard_write("set clipboard files", || {
        Clipboard::new()
            .map_err(|error| format!("Failed to open clipboard: {error}"))?
            .set()
            .file_list(&paths)
            .map_err(|error| format!("Failed to set clipboard files: {error}"))
    })
}

/// "report.docx", or "report.docx and 2 more" in the language-neutral form the row shows
/// next to its file icon: names only, as the full paths stay searchable in `text`.
fn files_preview(paths: &[String]) -> String {
    let names: Vec<String> = paths
        .iter()
        .map(|path| std::path::Path::new(path).file_name().map_or_else(|| path.clone(), |name| name.to_string_lossy().to_string()))
        .collect();
    preview_text(&names.join(", "))
}

fn write_clipboard_image(width: usize, height: usize, image: &RgbaImage) -> Result<(), String> {
    retry_clipboard_write("set clipboard image", || {
        Clipboard::new()
            .map_err(|error| format!("Failed to open clipboard: {error}"))?
            .set_image(ImageData {
                width,
                height,
                bytes: Cow::Owned(image.as_raw().clone()),
            })
            .map_err(|error| format!("Failed to set clipboard image: {error}"))
    })
}

fn write_clipboard_image_with_files(
    width: usize,
    height: usize,
    image: &RgbaImage,
    files: &[String],
) -> Result<(), String> {
    retry_clipboard_write("set clipboard image and files", || {
        Clipboard::new()
            .map_err(|error| format!("Failed to open clipboard: {error}"))?
            .set_image(ImageData {
                width,
                height,
                bytes: Cow::Owned(image.as_raw().clone()),
            })
            .map_err(|error| format!("Failed to set clipboard image: {error}"))?;

        let _clipboard = clipboard_win::Clipboard::new_attempts(10)
            .map_err(|error| format!("Failed to open clipboard for files: {error}"))?;
        clipboard_win::raw::set_file_list(files)
            .map_err(|error| format!("Failed to set clipboard files: {error}"))
    })
}

fn retry_clipboard_write(
    action: &str,
    mut write: impl FnMut() -> Result<(), String>,
) -> Result<(), String> {
    let mut last_error = None;

    for attempt in 0..CLIPBOARD_WRITE_RETRY_ATTEMPTS {
        match write() {
            Ok(()) => return Ok(()),
            Err(error) => {
                last_error = Some(error);

                if attempt + 1 < CLIPBOARD_WRITE_RETRY_ATTEMPTS {
                    thread::sleep(CLIPBOARD_WRITE_RETRY_DELAY);
                }
            }
        }
    }

    Err(format!(
        "Failed to {action} after {CLIPBOARD_WRITE_RETRY_ATTEMPTS} attempts: {}",
        last_error.unwrap_or_else(|| "unknown error".to_string())
    ))
}

#[cfg(test)]
#[path = "service_tests.rs"]
mod tests;
