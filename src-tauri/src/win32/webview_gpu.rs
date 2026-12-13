//! Which adapter a WebView2 GPU process starting now would render on, and ending the current
//! GPU process so the browser process starts a new one that picks again.
//!
//! Chromium's GPU process uses the adapter DXGI lists first and keeps it for its whole life.
//! On hybrid laptops that order can change shortly after sign-in, so a WebView created then
//! stays on the weaker adapter (docs/archive/investigations/startup-load-and-hangs.md).

use tauri::WebviewWindow;
use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2Controller, ICoreWebView2Environment8, ICoreWebView2_2,
    COREWEBVIEW2_PROCESS_KIND, COREWEBVIEW2_PROCESS_KIND_GPU,
};
use windows::{
    core::Interface,
    Win32::{
        Graphics::Dxgi::{CreateDXGIFactory1, IDXGIFactory1},
        System::Threading::{OpenProcess, TerminateProcess, PROCESS_TERMINATE},
    },
};

use super::process::ProcessHandle;

/// Exit code the GPU process is ended with, the same as Task Manager's "End task".
const ENDED_EXIT_CODE: u32 = u32::MAX;

/// The adapter DXGI lists first.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Adapter {
    /// The adapter LUID, which stays the same until the adapter restarts.
    pub(crate) luid: u64,
    pub(crate) name: String,
}

/// The adapter DXGI lists first right now; `None` when DXGI cannot list adapters.
pub(crate) fn preferred_adapter() -> Option<Adapter> {
    // SAFETY: plain DXGI factory and adapter calls; the returned description is a local copy.
    let description = unsafe {
        let factory: IDXGIFactory1 = CreateDXGIFactory1().ok()?;
        factory.EnumAdapters1(0).ok()?.GetDesc1().ok()?
    };
    let luid = description.AdapterLuid;
    let name_length = description
        .Description
        .iter()
        .position(|unit| *unit == 0)
        .unwrap_or(description.Description.len());
    Some(Adapter {
        luid: (u64::from(luid.HighPart as u32) << 32) | u64::from(luid.LowPart),
        name: String::from_utf16_lossy(&description.Description[..name_length]),
    })
}

/// Ends the GPU process of `window`'s WebView2 environment. Every window sharing that
/// environment keeps its page; the browser process starts a new GPU process on its own.
pub(crate) fn restart_gpu_process(window: &WebviewWindow) -> Result<(), String> {
    window
        .with_webview(|platform| {
            if let Err(error) = end_gpu_process(&platform.controller()) {
                eprintln!("failed to restart the WebView2 GPU process: {error}");
            }
        })
        .map_err(|error| error.to_string())
}

fn end_gpu_process(controller: &ICoreWebView2Controller) -> Result<(), String> {
    let process_id = gpu_process_id(controller)?.ok_or("WebView2 has no GPU process")?;
    // SAFETY: OpenProcess takes no pointers; the returned handle is owned by ProcessHandle,
    // which closes it.
    let process = unsafe { OpenProcess(PROCESS_TERMINATE, false, process_id) }
        .map(ProcessHandle)
        .map_err(|error| format!("failed to open the GPU process: {error}"))?;
    // SAFETY: `process.0` is a live handle opened with PROCESS_TERMINATE.
    unsafe { TerminateProcess(process.0, ENDED_EXIT_CODE) }
        .map_err(|error| format!("failed to end the GPU process: {error}"))
}

fn gpu_process_id(controller: &ICoreWebView2Controller) -> Result<Option<u32>, String> {
    let to_string = |error: windows::core::Error| error.to_string();
    // SAFETY: runs on the WebView2 UI thread inside `with_webview` with a live controller;
    // every interface below comes from it and is live for the calls, and every out pointer
    // is a live local.
    unsafe {
        let environment = controller
            .CoreWebView2()
            .and_then(|core| core.cast::<ICoreWebView2_2>())
            .and_then(|core| core.Environment())
            .and_then(|environment| environment.cast::<ICoreWebView2Environment8>())
            .map_err(to_string)?;
        let processes = environment.GetProcessInfos().map_err(to_string)?;
        let mut count = 0;
        processes.Count(&mut count).map_err(to_string)?;
        for index in 0..count {
            let process = processes.GetValueAtIndex(index).map_err(to_string)?;
            let mut kind = COREWEBVIEW2_PROCESS_KIND(0);
            process.Kind(&mut kind).map_err(to_string)?;
            if kind == COREWEBVIEW2_PROCESS_KIND_GPU {
                let mut process_id = 0;
                process.ProcessId(&mut process_id).map_err(to_string)?;
                return Ok(u32::try_from(process_id).ok());
            }
        }
        Ok(None)
    }
}
