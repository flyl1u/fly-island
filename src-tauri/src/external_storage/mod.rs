//! External Storage plugin: host-side device discovery and file operations.
//!
//! The listener and every command are inert until the webview starts them,
//! which the island only does while the plugin is installed and enabled.

mod devices;
mod eject;
mod entries;
mod icons;
mod notify;
mod paste;

use crate::win32;
use entries::ExternalEntry;
use std::sync::mpsc;
use tauri::{AppHandle, WebviewWindow};


#[tauri::command]
pub(crate) fn external_storage_start_monitor(app: AppHandle) -> Result<(), String> {
    notify::start(app)
}

#[tauri::command]
pub(crate) fn external_storage_stop_monitor() -> Result<(), String> {
    notify::stop()
}

#[tauri::command]
pub(crate) fn external_storage_list_devices() -> Result<devices::ExternalSnapshot, String> {
    Ok(devices::snapshot())
}

#[tauri::command]
pub(crate) fn external_storage_eject_device(device_id: String) -> Result<(), String> {
    devices::eject(&device_id)
}

#[tauri::command]
pub(crate) fn external_storage_list_entries(
    device_id: String,
    path: String,
) -> Result<Vec<ExternalEntry>, String> {
    entries::list_entries(&device_id, &path)
}

#[tauri::command]
pub(crate) fn external_storage_rename_entry(
    device_id: String,
    path: String,
    new_name: String,
) -> Result<(), String> {
    entries::rename_entry(&device_id, &path, &new_name)
}

#[tauri::command]
pub(crate) fn external_storage_copy_entries(
    device_id: String,
    paths: Vec<String>,
    cut: bool,
) -> Result<(), String> {
    entries::copy_entries(&device_id, &paths, cut)
}

#[tauri::command]
pub(crate) fn external_storage_delete_entries(
    window: WebviewWindow,
    device_id: String,
    paths: Vec<String>,
    permanent: bool,
) -> Result<(), String> {
    let hwnd = window
        .hwnd()
        .map_err(|error| format!("Cannot reach the island window: {error}"))?;
    entries::delete_entries(&device_id, &paths, hwnd, permanent)
}

/// Shell icons per extension, as PNG data URLs. Cheap after the first call.
#[tauri::command]
pub(crate) async fn external_storage_file_icons(
    keys: Vec<String>,
) -> std::collections::HashMap<String, String> {
    tauri::async_runtime::spawn_blocking(move || icons::icons_for(&keys))
        .await
        .unwrap_or_default()
}

/// Reports the name clashes a paste would run into, so the island can ask first.
#[tauri::command]
pub(crate) async fn external_storage_plan_paste(
    device_id: String,
    path: String,
    copy_suffix: String,
) -> Result<paste::PastePlan, String> {
    tauri::async_runtime::spawn_blocking(move || paste::plan_paste(&device_id, &path, &copy_suffix))
        .await
        .map_err(|error| error.to_string())?
}

/// Pastes whatever Explorer (or the island) put on the clipboard into `path`.
/// Large folders make this slow, so it never runs on the UI thread.
#[tauri::command]
pub(crate) async fn external_storage_paste_entries(
    device_id: String,
    path: String,
    choices: std::collections::HashMap<String, String>,
    copy_suffix: String,
) -> Result<paste::PasteOutcome, String> {
    tauri::async_runtime::spawn_blocking(move || {
        paste::paste_into(&device_id, &path, &choices, &copy_suffix)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub(crate) fn external_storage_clipboard_state() -> paste::ClipboardState {
    paste::clipboard_state()
}

#[tauri::command]
pub(crate) fn external_storage_open_entry(device_id: String, path: String) -> Result<(), String> {
    let (_, target) = entries::resolve(&device_id, &path)?;
    tauri_plugin_opener::open_path(&target, None::<&str>)
        .map_err(|error| format!("Cannot open the file: {error}"))
}

#[tauri::command]
pub(crate) fn external_storage_reveal_entry(device_id: String, path: String) -> Result<(), String> {
    let (_, target) = entries::resolve(&device_id, &path)?;
    tauri_plugin_opener::reveal_item_in_dir(&target)
        .map_err(|error| format!("Cannot show the file in its folder: {error}"))
}

/// Starts a native OLE drag so files land in Explorer or a chat window.
#[tauri::command]
pub(crate) async fn external_storage_start_drag(
    window: WebviewWindow,
    device_id: String,
    paths: Vec<String>,
) -> Result<(), String> {
    let targets = entries::resolve_many(&device_id, &paths)?.1;
    let (sender, receiver) = mpsc::channel();
    let target = window.clone();
    // The OLE drag loop has to run on the window's UI thread.
    window
        .run_on_main_thread(move || {
            let result = target
                .hwnd()
                .map_err(|error| error.to_string())
                .and_then(|hwnd| win32::ole::drag_files(hwnd, &targets));
            let _ = sender.send(result);
        })
        .map_err(|error| format!("Failed to start the drag: {error}"))?;
    tauri::async_runtime::spawn_blocking(move || receiver.recv())
        .await
        .map_err(|error| error.to_string())?
        .map_err(|_| "The drag ended unexpectedly.".to_string())?
        .map(|_| ())
}

macro_rules! tauri_commands {
    ($next:ident [$($done:tt)*] $($rest:tt)*) => {
        $next!([$($done)*
            crate::external_storage::external_storage_start_monitor,
            crate::external_storage::external_storage_stop_monitor,
            crate::external_storage::external_storage_list_devices,
            crate::external_storage::external_storage_eject_device,
            crate::external_storage::external_storage_list_entries,
            crate::external_storage::external_storage_rename_entry,
            crate::external_storage::external_storage_copy_entries,
            crate::external_storage::external_storage_delete_entries,
            crate::external_storage::external_storage_file_icons,
            crate::external_storage::external_storage_paste_entries,
            crate::external_storage::external_storage_plan_paste,
            crate::external_storage::external_storage_clipboard_state,
            crate::external_storage::external_storage_open_entry,
            crate::external_storage::external_storage_reveal_entry,
            crate::external_storage::external_storage_start_drag,
        ] $($rest)*)
    };
}
pub(crate) use tauri_commands;
