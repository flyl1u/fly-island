//! Moves the island's WebView2 onto the system's preferred GPU when that changes soon after
//! launch.
//!
//! At sign-in on hybrid laptops DXGI first lists the integrated GPU that drives the panel and
//! only switches to the discrete GPU a little later. The WebView2 GPU process picks its
//! adapter once, so an island started by the Run value rendered on the integrated GPU for the
//! whole session and dropped frames until it was reopened (docs/investigations/
//! docs/archive/investigations/startup-load-and-hangs.md). Restarting the GPU process is what reopening did, without
//! closing any window.

use std::{
    thread,
    time::{Duration, Instant},
};

use tauri::WebviewWindow;

use crate::win32::webview_gpu::{self, Adapter};

/// Long enough to cover the switch after sign-in; later changes are left to the user.
const WATCH_FOR: Duration = Duration::from_secs(600);
const CHECK_EVERY: Duration = Duration::from_secs(5);
/// Chromium falls back to software rendering after a few GPU process failures in a row.
const MAX_RESTARTS: u32 = 2;

/// Notes the adapter the island's GPU process is about to start on and watches for a change.
pub(crate) fn start_gpu_adapter_watch(window: WebviewWindow) {
    let Some(rendering_on) = webview_gpu::preferred_adapter() else {
        return;
    };
    let spawned = thread::Builder::new()
        .name("gpu-adapter-watch".into())
        .spawn(move || watch(&window, rendering_on));
    if let Err(error) = spawned {
        eprintln!("failed to start the GPU adapter watch: {error}");
    }
}

fn watch(window: &WebviewWindow, mut rendering_on: Adapter) {
    let started = Instant::now();
    let mut restarts = 0;
    while started.elapsed() < WATCH_FOR {
        thread::sleep(CHECK_EVERY);
        let Some(preferred) = webview_gpu::preferred_adapter() else {
            continue;
        };
        if !needs_restart(&rendering_on, &preferred, restarts) {
            continue;
        }
        eprintln!(
            "preferred GPU changed from {} to {}; restarting the WebView2 GPU process",
            rendering_on.name, preferred.name
        );
        match webview_gpu::restart_gpu_process(window) {
            Ok(()) => restarts += 1,
            Err(error) => eprintln!("failed to restart the WebView2 GPU process: {error}"),
        }
        rendering_on = preferred;
    }
}

fn needs_restart(rendering_on: &Adapter, preferred: &Adapter, restarts: u32) -> bool {
    restarts < MAX_RESTARTS && rendering_on.luid != preferred.luid
}

#[cfg(test)]
mod tests {
    use super::*;

    fn adapter(luid: u64, name: &str) -> Adapter {
        Adapter { luid, name: name.into() }
    }

    #[test]
    fn restarts_only_when_the_preferred_adapter_changes() {
        let integrated = adapter(0x116d8, "AMD Radeon(TM) 610M");
        let discrete = adapter(0x13b91, "NVIDIA GeForce RTX 4060 Laptop GPU");
        assert!(!needs_restart(&discrete, &discrete, 0));
        assert!(needs_restart(&integrated, &discrete, 0));
        assert!(needs_restart(&discrete, &integrated, 1));
    }

    #[test]
    fn compares_the_adapter_not_its_name() {
        let before = adapter(0x116d8, "AMD Radeon(TM) 610M");
        let restarted = adapter(0x249ea, "AMD Radeon(TM) 610M");
        assert!(needs_restart(&before, &restarted, 0));
        assert!(!needs_restart(&before, &adapter(0x116d8, "renamed"), 0));
    }

    #[test]
    fn stops_after_the_restart_limit() {
        let integrated = adapter(0x116d8, "AMD Radeon(TM) 610M");
        let discrete = adapter(0x13b91, "NVIDIA GeForce RTX 4060 Laptop GPU");
        assert!(!needs_restart(&integrated, &discrete, MAX_RESTARTS));
    }
}
