//! Persistent pin registry and commands (pins-index.json in app_data/pinned-images).
//!
//! Registry content (`text`, barcode/text payloads) is never logged. Position and visibility are
//! saved whenever a pin moves, resizes, closes or changes opacity/topmost state.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::{Duration, Instant};

use base64::Engine as _;
use serde::Serialize;
use tauri::{AppHandle, Manager};

use super::pin_index::{self, PinRecord};
use super::pin_window;

const INDEX_FILE: &str = "pins-index.json";
static STORE: OnceLock<Mutex<StoreState>> = OnceLock::new();
static NEXT_ID: AtomicU64 = AtomicU64::new(1);
static HIDE_ON_CAPTURE: AtomicBool = AtomicBool::new(false);
static CAPTURE_HIDDEN: Mutex<Vec<String>> = Mutex::new(Vec::new());

#[derive(Default)]
struct StoreState {
    dir: PathBuf,
    items: Vec<PinRecord>,
    last_write: Option<Instant>,
}

fn lock_store() -> MutexGuard<'static, StoreState> {
    STORE.get_or_init(|| Mutex::new(StoreState::default()))
        .lock().unwrap_or_else(PoisonError::into_inner)
}

fn write_file(index_path: &PathBuf, items: &[PinRecord]) -> Result<(), String> {
    let json = serde_json::to_string_pretty(items).map_err(|error| format!("贴图索引序列化失败：{error}"))?;
    let tmp = index_path.with_extension("json.tmp");
    std::fs::write(&tmp, json).map_err(|error| format!("无法写入贴图索引：{error}"))?;
    std::fs::rename(&tmp, index_path).map_err(|error| format!("无法保存贴图索引：{error}"))
}

fn persist_locked(state: &StoreState) -> Result<(), String> {
    if state.dir.as_os_str().is_empty() { return Ok(()); }
    write_file(&state.dir.join(INDEX_FILE), &state.items)
}

fn next_label() -> String {
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|value| value.as_nanos())
        .unwrap_or(0);
    let seq = NEXT_ID.fetch_add(1, Ordering::Relaxed);
    format!("pinned-image-{stamp}-{seq}")
}

fn snapshot_geometry(app: &AppHandle, label: &str) -> Option<(i32, i32, u32, u32)> {
    let window = app.get_webview_window(label)?;
    let pos = window.outer_position().ok()?;
    let size = window.outer_size().ok()?;
    Some((pos.x, pos.y, size.width, size.height))
}

/// Loads the index, drops entries whose image file vanished, removes orphan images, and restores pins.
pub(crate) fn init_store(app: &AppHandle) {
    let Ok(dir) = super::pin::pin_dir(app) else { return; };
    let _ = std::fs::create_dir_all(&dir);
    let path = dir.join(INDEX_FILE);
    let mut items: Vec<PinRecord> = std::fs::read_to_string(&path).ok()
        .and_then(|raw| serde_json::from_str(&raw).ok()).unwrap_or_default();
    items.retain(|item| item.text.as_deref().is_some_and(|t| !t.is_empty())
        || (!item.path.is_empty() && std::path::Path::new(&item.path).is_file()));
    let referenced: std::collections::HashSet<String> = items.iter()
        .filter_map(|item| PathBuf::from(&item.path).file_name().map(|n| n.to_string_lossy().into_owned()))
        .collect();
    {
        let mut state = lock_store();
        state.dir = dir;
        state.items = items.clone();
        let _ = persist_locked(&state);
    }
    super::pin::cleanup_orphans(app, &referenced);
}

/// Recreates persisted pin windows once the screenshot plugin is enabled.
pub(crate) fn restore_pins(app: &AppHandle) {
    let items: Vec<PinRecord> = lock_store().items.clone();
    if items.is_empty() { return; }
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(600)).await;
        for record in items {
            if !super::runtime::enabled() { break; }
            let scale = handle.primary_monitor().ok().flatten().map(|m| m.scale_factor()).unwrap_or(1.0).max(0.1);
            let width = record.width as f64 / scale;
            let height = record.height as f64 / scale;
            let path = record.path.clone();
            let built = pin_window::build_pin_window(
                handle.clone(), record.label.clone(), path, "index.html?window=pinned-image",
                width, height, Some((record.x, record.y)), Some((record.width, record.height)),
                false, record.topmost, record.shadow,
            ).await;
            if let Err(error) = built {
                eprintln!("failed to restore pin {}: {error}", record.label);
                continue;
            }
            if record.hidden {
                if let Some(window) = handle.get_webview_window(&record.label) { let _ = window.hide(); }
            }
        }
    });
}

pub(crate) fn geometry_event(app: &AppHandle, label: &str) {
    let Some((x, y, w, h)) = snapshot_geometry(app, label) else { return; };
    let mut state = lock_store();
    if !pin_index::update_geometry(&mut state.items, label, x, y, w, h) { return; }
    let due = state.last_write.is_none_or(|at| at.elapsed() >= Duration::from_millis(300));
    if due && persist_locked(&state).is_ok() { state.last_write = Some(Instant::now()); }
}

/// Registers a newly created pin window in the persistent index.
pub(crate) fn register_pin(record: PinRecord) {
    let mut state = lock_store();
    pin_index::upsert(&mut state.items, record);
    let _ = persist_locked(&state);
}

pub(crate) fn forget_pin(label: &str) -> Option<PinRecord> {
    let mut state = lock_store();
    let removed = pin_index::remove(&mut state.items, label);
    if removed.is_some() { let _ = persist_locked(&state); }
    removed
}

/// Called when the OS destroys a pin window: remember last geometry, keep file and index entry.
pub(crate) fn destroyed(app: &AppHandle, label: &str) {
    if let Some((x, y, w, h)) = snapshot_geometry(app, label) {
        let mut state = lock_store();
        if pin_index::update_geometry(&mut state.items, label, x, y, w, h) {
            let _ = persist_locked(&state);
        }
    }
}

/// Hides a persisted pin and remembers that state. Returns false for non-persisted windows (OCR result).
pub(crate) fn hide_pin(app: &AppHandle, label: &str) -> bool {
    {
        let mut state = lock_store();
        let Some(item) = state.items.iter_mut().find(|entry| entry.label == label) else { return false; };
        item.hidden = true;
        let _ = persist_locked(&state);
    }
    if let Some((x, y, w, h)) = snapshot_geometry(app, label) {
        let mut state = lock_store();
        if pin_index::update_geometry(&mut state.items, label, x, y, w, h) { let _ = persist_locked(&state); }
    }
    if let Some(window) = app.get_webview_window(label) { let _ = window.hide(); }
    true
}

#[tauri::command]
pub(crate) fn set_screenshot_pin_hide_on_capture(value: bool) {
    HIDE_ON_CAPTURE.store(value, Ordering::Release);
}

pub(crate) fn hide_for_capture(app: &AppHandle) {
    if !HIDE_ON_CAPTURE.load(Ordering::Acquire) { return; }
    let Ok(mut hidden) = CAPTURE_HIDDEN.lock() else { return; };
    hidden.clear();
    let labels: Vec<String> = lock_store().items.iter().map(|item| item.label.clone()).collect();
    for label in labels {
        if let Some(window) = app.get_webview_window(&label) {
            if window.is_visible().unwrap_or(false) {
                let _ = window.hide();
                hidden.push(label);
            }
        }
    }
}

pub(crate) fn restore_after_capture(app: &AppHandle) {
    let Ok(mut hidden) = CAPTURE_HIDDEN.lock() else { return; };
    let store_hidden: std::collections::HashSet<String> = lock_store().items.iter()
        .filter(|item| item.hidden).map(|item| item.label.clone()).collect();
    for label in hidden.drain(..) {
        if store_hidden.contains(&label) { continue; }
        if let Some(window) = app.get_webview_window(&label) { let _ = window.show(); }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PinMeta {
    pub(crate) text: Option<String>,
    pub(crate) opacity: f32,
    pub(crate) topmost: bool,
    pub(crate) shadow: bool,
    pub(crate) hidden: bool,
}

fn record_of(label: &str) -> Option<PinRecord> {
    lock_store().items.iter().find(|item| item.label == label).cloned()
}

#[tauri::command]
pub(crate) fn screenshot_pin_meta(label: String) -> Result<PinMeta, String> {
    let record = record_of(&label).ok_or_else(|| "贴图不存在或已销毁".to_string())?;
    Ok(PinMeta { text: record.text, opacity: record.opacity, topmost: record.topmost, shadow: record.shadow, hidden: record.hidden })
}

#[tauri::command]
pub(crate) fn screenshot_pin_update(label: String, opacity: Option<f32>, topmost: Option<bool>, shadow: Option<bool>) -> Result<PinMeta, String> {
    let mut state = lock_store();
    let Some(item) = state.items.iter_mut().find(|entry| entry.label == label) else {
        return Err("贴图不存在或已销毁".to_string());
    };
    if let Some(value) = opacity { item.opacity = pin_index::normalize_opacity(value); }
    if let Some(value) = topmost { item.topmost = value; }
    if let Some(value) = shadow { item.shadow = value; }
    let result = PinMeta { text: item.text.clone(), opacity: item.opacity, topmost: item.topmost, shadow: item.shadow, hidden: item.hidden };
    let _ = persist_locked(&state);
    Ok(result)
}

#[tauri::command]
pub(crate) fn screenshot_pin_set_hidden(app: AppHandle, label: String, hidden: bool) -> Result<(), String> {
    {
        let mut state = lock_store();
        let item = state.items.iter_mut().find(|entry| entry.label == label)
            .ok_or_else(|| "贴图不存在或已销毁".to_string())?;
        item.hidden = hidden;
        let _ = persist_locked(&state);
    }
    if let Some(window) = app.get_webview_window(&label) {
        if hidden { let _ = window.hide(); } else { let _ = window.show(); }
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn screenshot_pins_show_all(app: AppHandle) -> Result<(), String> {
    let labels: Vec<String> = lock_store().items.iter().map(|item| item.label.clone()).collect();
    {
        let mut state = lock_store();
        for item in &mut state.items { item.hidden = false; }
        let _ = persist_locked(&state);
    }
    for label in labels {
        if let Some(window) = app.get_webview_window(&label) { let _ = window.show(); }
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn screenshot_pins_hide_all(app: AppHandle) -> Result<(), String> {
    let labels: Vec<String> = lock_store().items.iter().map(|item| item.label.clone()).collect();
    {
        let mut state = lock_store();
        for item in &mut state.items { item.hidden = true; }
        let _ = persist_locked(&state);
    }
    for label in labels {
        if let Some(window) = app.get_webview_window(&label) { let _ = window.hide(); }
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn screenshot_pins_close_all(app: AppHandle) -> Result<(), String> {
    let items: Vec<PinRecord> = { let mut state = lock_store(); let items = state.items.clone(); state.items.clear(); let _ = persist_locked(&state); items };
    for record in items {
        if let Some(window) = app.get_webview_window(&record.label) { let _ = window.destroy(); }
        if !record.path.is_empty() { let _ = std::fs::remove_file(&record.path); }
        if let Ok(mut entries) = app.state::<Mutex<std::collections::HashMap<String, String>>>().lock() { entries.remove(&record.label); }
        let _ = app.state::<Mutex<std::collections::HashMap<String, super::PinPlacement>>>().lock().map(|mut entries| entries.remove(&record.label));
    }
    Ok(())
}

/// Overwrites the pin's PNG in place (highlight strokes composited by the window).
#[tauri::command]
pub(crate) fn screenshot_pin_replace_image(label: String, png_base64: String) -> Result<(), String> {
    let record = record_of(&label).ok_or_else(|| "贴图不存在或已销毁".to_string())?;
    if record.path.is_empty() { return Err("这张卡片不是图片贴图".to_string()); }
    let bytes = base64::engine::general_purpose::STANDARD.decode(png_base64.as_bytes())
        .map_err(|error| format!("图片数据无法解码：{error}"))?;
    std::fs::write(&record.path, bytes).map_err(|error| format!("无法写入贴图：{error}"))
}

fn image_png_bytes(bytes: &[u8]) -> Result<(Vec<u8>, u32, u32), String> {
    let image = image::load_from_memory(bytes).map_err(|error| format!("无法解析图片：{error}"))?;
    let (w, h) = image::GenericImageView::dimensions(&image);
    let mut png = Vec::new();
    image.write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png).map_err(|error| format!("无法编码图片：{error}"))?;
    Ok((png, w, h))
}

/// Pins the clipboard content (image, local image path, or plain text card) without overwriting the clipboard.
#[tauri::command]
pub(crate) async fn screenshot_pin_from_clipboard(app: AppHandle, window: tauri::WebviewWindow) -> Result<String, String> {
    super::runtime::require_enabled()?;
    let (bytes, width, height, text) = tauri::async_runtime::spawn_blocking(|| {
        let mut clipboard = arboard::Clipboard::new().map_err(|error| format!("无法打开剪贴板：{error}"))?;
        if let Ok(image) = clipboard.get_image() {
            let rgba = image::RgbaImage::from_raw(image.width as u32, image.height as u32, image.bytes.into_owned())
                .ok_or_else(|| "剪贴板图片数据异常".to_string())?;
            let (w, h) = image::GenericImageView::dimensions(&rgba);
            let mut png = Vec::new();
            image::DynamicImage::ImageRgba8(rgba).write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png)
                .map_err(|error| format!("无法编码图片：{error}"))?;
            return Ok((png, w, h, None::<String>));
        }
        let text = clipboard.get_text().map_err(|_| "剪贴板里没有图片或文字".to_string())?;
        let trimmed = text.trim();
        if !trimmed.is_empty() && std::path::Path::new(trimmed).is_file() {
            if let Ok(file) = std::fs::read(trimmed) {
                if let Ok((png, w, h)) = image_png_bytes(&file) { return Ok((png, w, h, None)); }
            }
        }
        if text.trim().is_empty() { return Err("剪贴板里没有图片或文字".to_string()); }
        Ok((Vec::new(), 0, 0, Some(text)))
    }).await.map_err(|error| format!("读取剪贴板任务失败：{error}"))??;

    let is_text = text.is_some();
    let scale = window.current_monitor().ok().flatten().map(|m| m.scale_factor()).unwrap_or(1.0).max(0.1);
    let monitor = window.current_monitor().ok().flatten();
    let (mw, mh) = monitor.as_ref().map(|m| (m.size().width, m.size().height)).unwrap_or((1920, 1080));
    let (mx, my) = monitor.as_ref().map(|m| (m.position().x, m.position().y)).unwrap_or((0, 0));
    let label = next_label();
    let (win_logical_w, win_logical_h, w_phys, h_phys) = if is_text {
        let content = text.clone().unwrap_or_default();
        let lines = content.lines().count().max(1) as f64;
        let card_w = 260.0_f64;
        let card_h = (lines * 22.0 + 44.0).clamp(84.0, 460.0);
        (card_w, card_h, (card_w * scale).round() as u32, (card_h * scale).round() as u32)
    } else {
        let (w, h, _glow) = super::pin_physical_dimensions(width, height, mw, mh, scale);
        (f64::from(w) / scale, f64::from(h) / scale, w, h)
    };
    let origin = (
        mx + (mw.saturating_sub(w_phys) / 2) as i32,
        my + (mh.saturating_sub(h_phys) / 2) as i32,
    );
    let path = if is_text { String::new() } else { super::pin::write_png_bytes(&app, &bytes)? };
    pin_window::build_pin_window(
        app.clone(), label.clone(), path.clone(), "index.html?window=pinned-image",
        win_logical_w, win_logical_h, Some(origin), Some((w_phys, h_phys)), false, true, false,
    ).await?;
    let (x, y, w, h) = snapshot_geometry(&app, &label).unwrap_or((origin.0, origin.1, w_phys, h_phys));
    register_pin(PinRecord {
        label: label.clone(), path, x, y, width: w, height: h, opacity: 1.0, topmost: true, shadow: false, hidden: false,
        text: if is_text { text } else { None },
    });
    Ok(label)
}

#[tauri::command]
pub(crate) fn screenshot_pin_count() -> usize {
    lock_store().items.len()
}
