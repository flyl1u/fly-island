//! External Storage plugin: host-side device discovery and file operations.
//!
//! The listener and every command are inert until the webview starts them,
//! which the island only does while the plugin is installed and enabled.
//!
//! Every command that touches a drive, the clipboard or the shell is `async` and
//! runs on a blocking thread: a folder listing on a slow card can take seconds,
//! and blocking the IPC thread with it would freeze the whole window.

pub(crate) mod devices;
pub(crate) mod entries;
mod icons;
mod notify;
mod paste;
mod publication;

use entries::ExternalListing;
use std::{collections::HashMap, sync::mpsc};
use tauri::{AppHandle, WebviewWindow};

/// Runs `work` on a blocking thread and joins it.
pub(crate) async fn blocking<T, F>(work: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| format!("The operation stopped unexpectedly: {error}"))?
}

/// Stops the device listener on shutdown so its thread and window class go away.
pub(crate) fn shutdown() {
    let _ = notify::stop();
}

#[tauri::command]
pub(crate) fn external_storage_start_monitor(app: AppHandle) -> Result<(), String> {
    notify::start(app)
}

#[tauri::command]
pub(crate) async fn external_storage_stop_monitor() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(notify::stop)
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub(crate) async fn external_storage_list_devices() -> Result<devices::ExternalSnapshot, String> {
    blocking(|| Ok(devices::snapshot())).await
}

#[tauri::command]
pub(crate) async fn external_storage_eject_device(device_id: String) -> Result<(), String> {
    blocking(move || devices::eject(&device_id)).await
}

#[tauri::command]
pub(crate) async fn external_storage_list_entries(
    device_id: String,
    path: String,
) -> Result<ExternalListing, String> {
    blocking(move || entries::list_entries(&device_id, &path)).await
}

#[tauri::command]
pub(crate) async fn external_storage_rename_entry(
    device_id: String,
    path: String,
    new_name: String,
    identity: String,
) -> Result<(), String> {
    blocking(move || entries::rename_entry(&device_id, &path, &identity, &new_name)).await
}

#[tauri::command]
pub(crate) async fn external_storage_copy_entries(
    device_id: String,
    paths: Vec<String>,
    cut: bool,
    identities: Vec<String>,
) -> Result<(), String> {
    blocking(move || entries::copy_entries(&device_id, &paths, &identities, cut)).await
}

#[tauri::command]
pub(crate) async fn external_storage_delete_entries(
    device_id: String,
    paths: Vec<String>,
    identities: Vec<String>,
    permanent: bool,
) -> Result<(), String> {
    blocking(move || entries::delete_entries(&device_id, &paths, &identities, permanent)).await
}

/// Shell icons per extension, as PNG data URLs. Cheap after the first call.
#[tauri::command]
pub(crate) async fn external_storage_file_icons(keys: Vec<String>) -> HashMap<String, String> {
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
    blocking(move || paste::plan_paste(&device_id, &path, &copy_suffix)).await
}

/// Pastes whatever Explorer (or the island) put on the clipboard into `path`.
/// Large folders make this slow, so it never runs on the UI thread.
#[tauri::command]
pub(crate) async fn external_storage_paste_entries(
    device_id: String,
    path: String,
    choices: HashMap<String, String>,
    copy_suffix: String,
    plan_id: String,
) -> Result<paste::PasteOutcome, String> {
    blocking(move || paste::paste_into(&device_id, &path, &choices, &copy_suffix, &plan_id)).await
}

#[tauri::command]
pub(crate) async fn external_storage_clipboard_state() -> paste::ClipboardState {
    tauri::async_runtime::spawn_blocking(paste::clipboard_state)
        .await
        .unwrap_or(paste::ClipboardState { count: 0, cut: false })
}

#[tauri::command]
pub(crate) async fn external_storage_open_entry(
    device_id: String, path: String, identity: Option<String>,
) -> Result<(), String> {
    blocking(move || {
        let (target, _pin) = if let Some(token) = identity {
            let (target, _, pin) = entries::selected(&device_id, &path, &token, false)?;
            (target, pin)
        } else {
            let (_, target) = entries::resolve(&device_id, &path)?;
            let stamp = crate::win32::file_op::file_stamp(&target).map_err(|e| e.to_string())?;
            if !stamp.is_dir { return Err("Select the file again".into()); }
            let pin = crate::win32::disk_transfer::Pinned::open(&target, stamp, false)
                .map_err(|e| e.to_string())?;
            (target, pin)
        };
        tauri_plugin_opener::open_path(&target, None::<&str>)
            .map_err(|error| format!("Cannot open the file: {error}"))
    }).await
}

#[tauri::command]
pub(crate) async fn external_storage_reveal_entry(
    device_id: String, path: String, identity: String,
) -> Result<(), String> {
    blocking(move || {
        let (target, _, _pin) = entries::selected(&device_id, &path, &identity, false)?;
        tauri_plugin_opener::reveal_item_in_dir(&target)
            .map_err(|error| format!("Cannot show the file in its folder: {error}"))
    }).await
}

/// Starts a native OLE drag so files land in Explorer or a chat window.
#[tauri::command]
pub(crate) async fn external_storage_start_drag(
    window: WebviewWindow,
    device_id: String,
    paths: Vec<String>,
    identities: Vec<String>,
) -> Result<(), String> {
    let pinned = blocking(move || entries::selected_many(&device_id, &paths, &identities)).await?;
    let targets = pinned.iter().map(|(path, _, _)| path.clone()).collect::<Vec<_>>();
    let (sender, receiver) = mpsc::channel();
    let target = window.clone();
    // The OLE drag loop has to run on the window's UI thread.
    window
        .run_on_main_thread(move || {
            let result = target
                .hwnd()
                .map_err(|error| error.to_string())
                .and_then(|hwnd| crate::win32::ole::drag_files(hwnd, &targets));
            drop(pinned);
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
