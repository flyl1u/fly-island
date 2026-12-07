//! Keep the existing WebView, with a real small HWND while the desktop is live.
use std::{sync::{mpsc, Mutex}, time::Duration};
use tauri::{Manager, WebviewWindow};

type Display = [i64; 4];
static COMPACT: Mutex<Option<(u64, Display)>> = Mutex::new(None);

pub(super) fn display(id: u64) -> Result<Display, String> {
    COMPACT.lock().map_err(|error| error.to_string())?
        .filter(|(current, _)| *current == id).map(|(_, display)| display)
        .ok_or_else(|| "The recording panel is not ready.".into())
}

pub(in crate::screenshot) fn forget(id: u64) -> bool {
    if let Ok(mut state) = COMPACT.lock() {
        if state.is_some_and(|(current, _)| current == id) {
            *state = None;
            return true;
        }
    }
    false
}

async fn on_main(
    overlay: WebviewWindow, id: u64, task: impl FnOnce(&WebviewWindow) -> Result<(), String> + Send + 'static,
) -> Result<(), String> {
    super::qualify(&overlay, id)?;
    let (sender, receiver) = mpsc::sync_channel(1);
    let win = overlay.clone();
    overlay.run_on_main_thread(move || {
        let _ = sender.send(super::qualify(&win, id).and_then(|()| task(&win)));
    }).map_err(|error| error.to_string())?;
    tauri::async_runtime::spawn_blocking(move || receiver.recv_timeout(Duration::from_secs(3)))
        .await.map_err(|error| error.to_string())?.map_err(|error| error.to_string())?
}

#[tauri::command]
pub(crate) async fn screenshot_recording_clip(
    window: WebviewWindow, id: u64, panel: Option<[i32; 4]>, hide_island: Option<bool>,
) -> Result<(), String> {
    on_main(window, id, move |overlay| {
        let hwnd = overlay.hwnd().map_err(|error| error.to_string())?;
        if let Some(panel) = panel {
            if !super::enabled() { return Err("Screen recording is disabled.".into()); }
            let bounds = crate::screenshot::window::screen_bounds(overlay)?;
            validate(bounds, panel)?;
            crate::win32::recording::set_capture_exclusion(hwnd, true)?;
            // A clipped fullscreen HWND still looks like an occluder to some video players.
            // Leave fullscreen and actually reduce the HWND before starting monitor acquisition.
            let result = overlay.set_fullscreen(false).map_err(|error| error.to_string())
                .and_then(|()| crate::win32::recording::place_panel(hwnd, panel));
            if let Err(error) = result {
                let _ = crate::win32::recording::set_capture_exclusion(hwnd, false);
                let _ = crate::screenshot::window::restore_recording_selection(overlay, bounds);
                return Err(error);
            }
            *COMPACT.lock().map_err(|error| error.to_string())? = Some((id, bounds));
            if !hide_island.unwrap_or(false) {
                crate::screenshot::window::restore_main(overlay.app_handle());
            }
            crate::screenshot::window::return_recording_focus(overlay);
        } else if let Ok(bounds) = display(id) {
            crate::win32::recording::set_capture_exclusion(hwnd, false)?;
            crate::screenshot::window::hide_main_for_overlay(overlay.app_handle());
            crate::screenshot::window::restore_recording_selection(overlay, bounds)?;
            forget(id);
            crate::screenshot::hotkey::set_escape(true);
        }
        Ok(())
    }).await
}

#[tauri::command]
pub(crate) async fn screenshot_recording_panel_size(window: WebviewWindow, id: u64, size: [u32; 2]) -> Result<(), String> {
    on_main(window, id, move |overlay| {
        display(id)?;
        // Never shrink the HWND while HTML5 video fullscreen preview is active.
        if overlay.is_fullscreen().unwrap_or(false) {
            return Ok(());
        }
        let [width, height] = size;
        if !(60..=4096).contains(&width) || !(35..=4096).contains(&height) {
            return Err("Invalid recording panel size.".into());
        }
        let hwnd = overlay.hwnd().map_err(|error| error.to_string())?;
        crate::win32::recording::resize_panel(hwnd, width as i32, height as i32)
    }).await
}

fn validate([x, y, w, h]: Display, panel: [i32; 4]) -> Result<(), String> {
    let [a, b, c, d] = panel.map(i64::from);
    if a < x || b < y || c > x + w || d > y + h || c - a < 60 || d - b < 35 {
        return Err("The recording panel is outside the display.".into());
    }
    Ok(())
}
