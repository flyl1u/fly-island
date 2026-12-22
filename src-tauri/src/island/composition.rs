//! DWM can restart without a display or GPU change, even on systems where live
//! glass capture is disabled (#258). Windows 8+ doesn't promise a composition
//! change message, so also observe the compositor on the monitor worker's tick.

use std::{sync::mpsc, time::Duration};
use tauri::WebviewWindow;

use crate::{app_log, win32::island_stage};

pub(super) struct CompositionWatch {
    pid: Option<u32>,
    attempts_left: u8,
}

impl CompositionWatch {
    pub(super) fn new() -> Self {
        Self {
            pid: island_stage::compositor_pid(),
            attempts_left: 0,
        }
    }

    pub(super) fn check(&mut self, window: &WebviewWindow) {
        self.observe(island_stage::compositor_pid(), || {
            let restored = restore_stage(window);
            let reason = if restored {
                "dwm_restarted"
            } else {
                "restore_failed"
            };
            app_log::event(
                app_log::Category::Window,
                "stage_composition",
                &[("reason", reason)],
            );
            restored
        });
    }

    fn observe(&mut self, pid: Option<u32>, restore: impl FnOnce() -> bool) {
        // Keep the last known compositor across the gap while Windows replaces it.
        let Some(pid) = pid else { return };
        if self.pid.replace(pid).is_some_and(|old| old != pid) {
            // The window may appear before DWM can accept surface updates.
            self.attempts_left = 3;
        }
        if self.attempts_left > 0 {
            self.attempts_left -= 1;
            if restore() {
                self.attempts_left = 0;
            }
        }
    }
}

fn restore_stage(window: &WebviewWindow) -> bool {
    let (tx, rx) = mpsc::sync_channel(1);
    let stage = window.clone();
    let queued = window.run_on_main_thread(move || {
        let _ = tx.send(stage.hwnd().is_ok_and(island_stage::restore_transparency));
    });
    queued.is_ok() && rx.recv_timeout(Duration::from_secs(1)).unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::CompositionWatch;

    #[test]
    fn stage_258_recovers_once_when_dwm_restarts_without_a_display_change() {
        let mut watch = CompositionWatch {
            pid: None,
            attempts_left: 0,
        };
        let mut restored = Vec::new();
        for pid in [
            None,
            Some(1),
            None,
            Some(1),
            None,
            Some(2),
            Some(2),
            Some(3),
        ] {
            watch.observe(pid, || {
                restored.push(pid);
                true
            });
        }
        assert_eq!(restored, [Some(2), Some(3)]);
    }

    #[test]
    fn stage_258_retries_while_dwm_starts_but_never_on_every_tick() {
        let mut watch = CompositionWatch {
            pid: Some(1),
            attempts_left: 0,
        };
        let mut attempts = 0;
        for _ in 0..10 {
            watch.observe(Some(2), || {
                attempts += 1;
                false
            });
        }
        assert_eq!(attempts, 3);
        watch.observe(Some(3), || false);
        watch.observe(Some(3), || {
            attempts += 1;
            true
        });
        watch.observe(Some(3), || panic!("already restored"));
        assert_eq!(attempts, 4);
    }
}
