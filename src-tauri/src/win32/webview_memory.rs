use tauri::WebviewWindow;
use windows::core::Interface;
use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
};

/// Asks WebView2 to prefer lower memory use while the window is hidden or idle.
/// WebView2 applies this on its UI thread and may keep recent data when performance needs it.
pub(crate) fn set_low(window: &WebviewWindow, low: bool) -> Result<(), String> {
    window
        .with_webview(move |platform| {
            let result = (|| -> Result<(), String> {
                // SAFETY: `with_webview` runs on the WebView2 UI thread with a live controller.
                let core = unsafe { platform.controller().CoreWebView2() }
                    .map_err(|error| error.to_string())?;
                let webview = core
                    .cast::<ICoreWebView2_19>()
                    .map_err(|error| error.to_string())?;
                // SAFETY: all calls run on the controller's UI thread and the interface is live.
                unsafe {
                    webview.SetMemoryUsageTargetLevel(if low {
                        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
                    } else {
                        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
                    })
                }
                .map_err(|error| error.to_string())
            })();
            if let Err(error) = result {
                eprintln!("failed to set WebView2 memory usage level: {error}");
            }
        })
        .map_err(|error| error.to_string())
}
