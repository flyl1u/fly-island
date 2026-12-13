use tauri::AppHandle;

use crate::{clipboard_history::parse_shortcut_binding, win32::window_topmost};

#[tauri::command]
pub(crate) async fn configure_window_topmost(
    app: AppHandle,
    enabled: bool,
    shortcut: String,
    options: window_topmost::Options,
) -> Result<(), String> {
    let binding = if enabled && !shortcut.trim().is_empty() {
        Some(parse_shortcut_binding(&shortcut).ok_or("invalid")?)
    } else {
        None
    };
    on_main(&app, move || window_topmost::configure(binding, options)).await
}

#[tauri::command]
pub(crate) async fn clear_window_topmost(app: AppHandle) -> Result<(), String> {
    on_main(&app, window_topmost::clear).await
}

#[tauri::command]
pub(crate) async fn list_window_topmost_apps() -> Result<Vec<crate::win32::desktop_apps::DesktopApp>, String> {
    tauri::async_runtime::spawn_blocking(crate::win32::desktop_apps::list)
        .await
        .map_err(|_| "unavailable".to_owned())
}

async fn on_main(
    app: &AppHandle,
    action: impl FnOnce() -> Result<(), &'static str> + Send + 'static,
) -> Result<(), String> {
    let (send, receive) = tokio::sync::oneshot::channel();
    app.run_on_main_thread(move || {
        let _ = send.send(action());
    })
    .map_err(|_| "unavailable")?;
    receive.await.map_err(|_| "unavailable")?.map_err(str::to_owned)
}

pub(crate) fn shutdown() {
    window_topmost::shutdown();
}

macro_rules! tauri_commands {
    ($next:ident [$($done:tt)*] $($rest:tt)*) => {
        $next!([
            $($done)*
            crate::window_topmost::configure_window_topmost,
            crate::window_topmost::clear_window_topmost,
            crate::window_topmost::list_window_topmost_apps,
        ] $($rest)*)
    };
}
pub(crate) use tauri_commands;
