use tauri::WebviewWindow;
use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_3;
use webview2_com::TrySuspendCompletedHandler;
use windows::core::Interface;

/// Suspends or resumes the window's WebView2. A suspended webview stops running script and drops
/// most of its renderer's working set; `Resume` brings it back on the next frame. Only a hidden
/// window is suspended: WebView2 refuses to suspend one that is still visible.
pub(crate) fn set_suspended(window: &WebviewWindow, suspended: bool) -> Result<(), String> {
    window
        .with_webview(move |platform| {
            let result = (|| -> Result<(), String> {
                // SAFETY: `with_webview` runs on the WebView2 UI thread with a live controller.
                let core = unsafe { platform.controller().CoreWebView2() }
                    .map_err(|error| error.to_string())?;
                let webview = core.cast::<ICoreWebView2_3>().map_err(|error| error.to_string())?;
                // SAFETY: the interface is live and every call stays on the controller's UI thread.
                unsafe {
                    if suspended {
                        let handler = TrySuspendCompletedHandler::create(Box::new(|result, _suspended| result));
                        webview.TrySuspend(&handler).map_err(|error| error.to_string())
                    } else {
                        webview.Resume().map_err(|error| error.to_string())
                    }
                }
            })();
            if let Err(error) = result {
                eprintln!("failed to change WebView2 suspension: {error}");
            }
        })
        .map_err(|error| error.to_string())
}
