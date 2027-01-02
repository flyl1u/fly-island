//! Shared builder for pin windows (screenshot pins, restored pins and clipboard pins).

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

use super::PinPlacement;

/// Registers label maps and builds one pin window on the main thread with a 10s timeout.
#[expect(clippy::too_many_arguments, reason = "Window construction reads clearer with explicit geometry and flags")]
pub(crate) async fn build_pin_window(
    app: AppHandle,
    label: String,
    path: String,
    url: &str,
    width: f64,
    height: f64,
    origin: Option<(i32, i32)>,
    physical_size: Option<(u32, u32)>,
    is_ocr: bool,
    topmost: bool,
    shadow: bool,
) -> Result<(), String> {
    let placement = PinPlacement { origin, physical_size };
    app.state::<std::sync::Mutex<std::collections::HashMap<String, String>>>()
        .lock().map_err(|e| format!("贴图状态不可用：{e}"))?.insert(label.clone(), path);
    app.state::<std::sync::Mutex<std::collections::HashMap<String, PinPlacement>>>()
        .lock().map_err(|e| format!("贴图状态不可用：{e}"))?.insert(label.clone(), placement);

    let (sender, receiver) = std::sync::mpsc::sync_channel::<Result<(), String>>(1);
    let app_main = app.clone();
    let label_main = label.clone();
    let url_string = url.to_string();
    let center_fallback = origin.is_none();
    app.run_on_main_thread(move || {
        let result = (|| -> Result<(), String> {
            super::runtime::require_enabled()?;
            let builder = WebviewWindowBuilder::new(&app_main, &label_main, WebviewUrl::App(url_string.into()))
                .title("Fly Island")
                .inner_size(width, height)
                .decorations(false)
                .transparent(!is_ocr)
                .always_on_top(topmost)
                .skip_taskbar(true)
                .resizable(is_ocr)
                .shadow(if is_ocr { true } else { shadow })
                .visible(false);
            let builder = if center_fallback { builder.center() } else { builder };
            let window = builder.build().map_err(|error| format!("无法创建贴图窗口：{error}"))?;
            if let Some((x, y)) = origin {
                let _ = window.set_position(tauri::PhysicalPosition::new(x, y));
            }
            if let Some((w, h)) = physical_size {
                let _ = window.set_size(tauri::Size::Physical(tauri::PhysicalSize::new(w, h)));
            }
            let app_event = app_main.clone();
            let label_event = label_main.clone();
            window.on_window_event(move |event| {
                if matches!(event, tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_)) {
                    super::pin_store::geometry_event(&app_event, &label_event);
                }
            });
            Ok(())
        })();
        let _ = sender.send(result);
    }).map_err(|error| format!("无法调度贴图窗口创建：{error}"))?;

    let built = tauri::async_runtime::spawn_blocking(move || {
        receiver.recv_timeout(std::time::Duration::from_secs(10))
    })
    .await
    .map_err(|error| format!("贴图任务失败：{error}"))?
    .map_err(|_| "创建贴图窗口超时".to_string())?;

    if let Err(error) = &built {
        if let Ok(mut map) = app.state::<std::sync::Mutex<std::collections::HashMap<String, String>>>().lock() { map.remove(&label); }
        if let Ok(mut map) = app.state::<std::sync::Mutex<std::collections::HashMap<String, PinPlacement>>>().lock() { map.remove(&label); }
        eprintln!("screenshot pin window failed: {error}");
    }
    built
}
