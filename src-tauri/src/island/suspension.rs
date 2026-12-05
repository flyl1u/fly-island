use std::{cell::Cell, time::Duration};
use tauri::{AppHandle, WebviewWindow};

use crate::win32::webview_suspend;

const SUSPEND_AFTER_HIDDEN: Duration = Duration::from_secs(180);

#[derive(Clone, Copy)]
struct Suspension {
    generation: u64,
    explicitly_hidden: bool,
    requested: Option<u64>,
}

impl Suspension {
    fn can_suspend(self, generation: u64, visible: bool) -> bool {
        self.generation == generation && self.explicitly_hidden && !visible && self.requested.is_none()
    }

    fn suspend_failed(&mut self, generation: u64) {
        if self.requested == Some(generation) {
            self.requested = None;
        }
    }
}

// The delayed check, the COM call and all visibility changes are serialized on the UI thread.
thread_local! {
    static STATE: Cell<Suspension> = const { Cell::new(Suspension {
        generation: 0, explicitly_hidden: false, requested: None,
    }) };
}

pub(super) fn hide(window: &WebviewWindow) {
    let view = window.clone();
    let queued = window.run_on_main_thread(move || {
        // Hiding the outer window alone does not set CoreWebView2Controller.IsVisible.
        if let Err(error) = view.hide().and_then(|()| view.as_ref().hide()) {
            eprintln!("failed to hide the island WebView2: {error}");
            return;
        }
        let mut state = STATE.get();
        state.explicitly_hidden = true;
        state.generation = state.generation.wrapping_add(1);
        STATE.set(state);
        schedule_suspend(view, state.generation);
    });
    if let Err(error) = queued {
        eprintln!("failed to queue the island hide: {error}");
    }
}

pub(crate) fn reveal_window(window: &WebviewWindow) -> Result<(), String> {
    let view = window.clone();
    window.run_on_main_thread(move || {
        wake(&view, true);
        if let Err(error) = view.as_ref().show().and_then(|()| view.show()) {
            eprintln!("failed to show the island WebView2: {error}");
        }
    }).map_err(|error| error.to_string())
}

/// Allows an action to run in the hidden page without revealing the window.
pub(crate) fn wake_island_webview(app: &AppHandle) {
    if let Ok(window) = super::main_window(app) {
        let view = window.clone();
        if let Err(error) = window.run_on_main_thread(move || wake(&view, false)) {
            eprintln!("failed to queue the island WebView2 wake: {error}");
        }
    }
}

fn wake(window: &WebviewWindow, showing: bool) {
    let mut state = STATE.get();
    if !state.explicitly_hidden && state.requested.is_none() {
        return;
    }
    state.generation = state.generation.wrapping_add(1);
    state.explicitly_hidden &= !showing;
    let requested = state.requested.take();
    STATE.set(state);
    if requested.is_some() {
        resume(window);
    }
    if state.explicitly_hidden {
        schedule_suspend(window.clone(), state.generation);
    }
}

fn resume(window: &WebviewWindow) {
    let report = |error| eprintln!("failed to resume the island WebView2: {error}");
    if let Err(error) = webview_suspend::resume(window, report) {
        report(error);
    }
}

fn schedule_suspend(window: WebviewWindow, generation: u64) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(SUSPEND_AFTER_HIDDEN).await;
        let view = window.clone();
        if let Err(error) = window.run_on_main_thread(move || suspend(&view, generation)) {
            eprintln!("failed to queue the island WebView2 suspend: {error}");
        }
    });
}

fn suspend(window: &WebviewWindow, generation: u64) {
    let mut state = STATE.get();
    if !state.can_suspend(generation, window.is_visible().unwrap_or(true)) {
        return;
    }
    state.requested = Some(generation);
    STATE.set(state);
    let view = window.clone();
    let completed = move |result| match result {
        Err(error) => {
            eprintln!("failed to suspend the hidden island WebView2: {error}");
            let mut state = STATE.get();
            state.suspend_failed(generation);
            STATE.set(state);
        }
        Ok(()) if STATE.get().requested.is_none() => {
            // A wake may have run while WebView2 was still completing TrySuspend.
            resume(&view);
        }
        Ok(()) => {}
    };
    if let Err(error) = webview_suspend::try_suspend(window, completed.clone()) {
        completed(Err(error));
    }
}

#[cfg(test)]
mod tests {
    use super::Suspension;

    #[test]
    fn only_the_current_explicit_hide_can_suspend() {
        let mut state = Suspension { generation: 2, explicitly_hidden: true, requested: None };
        assert!(state.can_suspend(2, false));
        assert!(!state.can_suspend(1, false));
        assert!(!state.can_suspend(2, true));
        state.explicitly_hidden = false;
        assert!(!state.can_suspend(2, false));
    }

    #[test]
    fn a_failed_attempt_only_clears_its_own_request() {
        let mut state = Suspension { generation: 2, explicitly_hidden: true, requested: Some(2) };
        assert!(!state.can_suspend(2, false));
        state.suspend_failed(1);
        assert_eq!(state.requested, Some(2));
        state.suspend_failed(2);
        assert!(state.can_suspend(2, false));
    }
}
