use tauri::{webview::PlatformWebview, WebviewWindow};
use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_3;
use webview2_com::TrySuspendCompletedHandler;
use windows::core::Interface;

fn suspend_interface(platform: PlatformWebview) -> Result<ICoreWebView2_3, String> {
    // SAFETY: callers run inside with_webview on the live controller's UI thread.
    let core = unsafe { platform.controller().CoreWebView2() }.map_err(|error| error.to_string())?;
    core.cast().map_err(|error| error.to_string())
}

pub(crate) fn try_suspend(
    window: &WebviewWindow,
    completed: impl Fn(Result<(), String>) + Clone + Send + 'static,
) -> Result<(), String> {
    window
        .with_webview(move |platform| {
            let result = (|| -> Result<(), String> {
                let webview = suspend_interface(platform)?;
                let completed = completed.clone();
                let handler = TrySuspendCompletedHandler::create(Box::new(move |result, suspended| {
                    completed(result.map_err(|error| error.to_string()).and_then(|()| {
                        suspended.then_some(()).ok_or_else(|| "WebView2 declined the request".into())
                    }));
                    Ok(())
                }));
                // SAFETY: the interface and handler are live on the controller's UI thread.
                unsafe { webview.TrySuspend(&handler) }.map_err(|error| error.to_string())
            })();
            if let Err(error) = result {
                completed(Err(error));
            }
        })
        .map_err(|error| error.to_string())
}

pub(crate) fn resume(
    window: &WebviewWindow,
    on_error: impl FnOnce(String) + Send + 'static,
) -> Result<(), String> {
    window
        .with_webview(move |platform| {
            let result = suspend_interface(platform).and_then(|webview| {
                // SAFETY: the interface is live and the call stays on the controller's UI thread.
                unsafe { webview.Resume() }.map_err(|error| error.to_string())
            });
            if let Err(error) = result {
                on_error(error);
            }
        })
        .map_err(|error| error.to_string())
}
