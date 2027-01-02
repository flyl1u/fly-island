//! Delayed screenshot countdown: keeps menus open while counting down, then freezes fresh.

use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Mutex, PoisonError};

use tauri::AppHandle;

static DELAY_SECONDS: AtomicU32 = AtomicU32::new(0);
static DELAYING: AtomicBool = AtomicBool::new(false);
static CANCEL: AtomicBool = AtomicBool::new(false);
static LABEL: Mutex<String> = Mutex::new(String::new());

pub(crate) fn delay_seconds() -> u32 {
    DELAY_SECONDS.load(Ordering::Acquire)
}

/// Called by the screenshot Esc hotkey while counting down. Returns true when a countdown was cancelled.
pub(crate) fn cancel() -> bool {
    if !DELAYING.load(Ordering::Acquire) { return false; }
    CANCEL.store(true, Ordering::Release);
    true
}

pub(crate) fn start(app: &AppHandle, seconds: u32) -> Result<(), String> {
    if DELAYING.swap(true, Ordering::AcqRel) { return Ok(()); }
    CANCEL.store(false, Ordering::Release);
    let template = LABEL.lock().unwrap_or_else(PoisonError::into_inner).clone();
    let template = if template.trim().is_empty() { "{n}".to_string() } else { template };
    super::hotkey::set_escape(true);
    let handle = app.clone();
    std::thread::spawn(move || {
        let completed = crate::win32::countdown_window::run(&template, seconds.clamp(1, 10), &CANCEL);
        super::hotkey::set_escape(false);
        DELAYING.store(false, Ordering::Release);
        if completed && super::runtime::enabled() {
            let _ = super::window::show_overlay_now(&handle);
        }
    });
    Ok(())
}

#[tauri::command]
pub(crate) fn set_screenshot_capture_delay(seconds: u32, label: String) {
    DELAY_SECONDS.store(seconds.min(10), Ordering::Release);
    let trimmed: String = label.chars().take(120).collect();
    if let Ok(mut current) = LABEL.lock() { *current = trimmed; }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn delay_is_clamped_and_cancel_only_consumes_active_countdowns() {
        set_screenshot_capture_delay(30, "x".repeat(200));
        assert_eq!(delay_seconds(), 10);
        assert!(!cancel());
        DELAYING.store(true, Ordering::Release);
        assert!(cancel());
        assert!(CANCEL.load(Ordering::Acquire));
        DELAYING.store(false, Ordering::Release);
        set_screenshot_capture_delay(0, "{n}".into());
    }
}
