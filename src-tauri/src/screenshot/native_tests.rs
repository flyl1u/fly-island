//! Isolated desktop probe: no app services, settings, hotkey registration or clipboard writes.
use super::*;
use std::{sync::mpsc, time::Duration};
use tauri::window::Color;

fn observe_preparation(region: (i32, i32, i32, i32)) -> (mpsc::Receiver<()>, std::thread::JoinHandle<f64>) {
    let (ready, receiver) = mpsc::channel();
    let sample = std::thread::spawn(move || {
        let mut source = crate::win32::desktop_duplication::Duplication::open((region.0, region.1)).expect("sampling duplication");
        let mut minimum = 255.0_f64;
        let started = std::time::Instant::now();
        let mut notified = false;
        while started.elapsed() < Duration::from_millis(300) {
            source.next_frame(8, region).expect("sample frame");
            if let Some(frame) = source.read_region_full(region).expect("read sample") {
                let value = frame.bgra.as_chunks::<4>().0.iter().map(|pixel| f64::from(pixel[0])).sum::<f64>()
                    / f64::from(frame.width * frame.height);
                minimum = minimum.min(value);
                if !notified { let _ = ready.send(()); notified = true; }
            }
        }
        minimum
    });
    (receiver, sample)
}

fn brightness(region: (i32, i32, i32, i32)) -> f64 {
    // Production's hidden-overlay copy is GDI. Keeping a second duplication session here
    // conflicts with the independent display observer on the same output.
    let (width, height, rgba) = crate::win32::screen_capture::capture(region).expect("capture");
    assert_eq!(rgba.len(), width as usize * height as usize * 4);
    rgba.as_chunks::<4>().0.iter().map(|pixel| f64::from(pixel[0])).sum::<f64>() / f64::from(width * height)
}

#[test]
#[ignore = "Requires an interactive Windows desktop; briefly displays an isolated capture probe"]
fn repeated_overlay_capture_keeps_clean_desktop() {
    let mut context = tauri::generate_context!();
    context.config_mut().app.windows.clear();
    context.config_mut().identifier = "com.flyisland.capture-probe".into();
    let probe_data = std::env::temp_dir().join("fly-island-capture-probe-webview");
    std::fs::create_dir_all(&probe_data).expect("isolated WebView data");
    let (sender, receiver) = mpsc::channel();
    let app = tauri::Builder::default().any_thread().setup(move |app| {
        tauri::async_runtime::block_on(crate::screenshot::runtime::configure_screenshot_plugin(app.handle().clone(), true, String::new()))?;
        WebviewWindowBuilder::new(app, "capture-probe-background", WebviewUrl::External("about:blank".parse()?))
            .title("Fly Island capture probe").decorations(false).shadow(false).always_on_top(true)
            .focused(false).position(40.0, 80.0).inner_size(320.0, 220.0)
            .data_directory(probe_data.clone())
            .background_color(Color(242, 242, 242, 255)).build().map_err(|error| format!("background: {error}"))?;
        // Use an empty WebView instead of the app page: only production native lifecycle runs here.
        WebviewWindowBuilder::new(app, WINDOW_LABEL, WebviewUrl::External("about:blank".parse()?))
            .decorations(false).shadow(false).always_on_top(true).focused(false).visible(false)
            .data_directory(probe_data)
            .background_color(Color(0, 0, 0, 255)).build().map_err(|error| format!("overlay: {error}"))?;
        let handle = app.handle().clone();
        std::thread::spawn(move || {
            let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                let background = handle.get_webview_window("capture-probe-background").expect("background");
                let overlay = handle.get_webview_window(WINDOW_LABEL).expect("overlay");
                std::thread::sleep(Duration::from_millis(400));
                background.eval("document.documentElement.style.background='#f2f2f2'").expect("paint background");
                overlay.eval("document.documentElement.style.background='#000'").expect("paint overlay");
                std::thread::sleep(Duration::from_millis(200));
                let origin = background.inner_position().expect("position");
                let region = (origin.x + 60, origin.y + 60, origin.x + 160, origin.y + 140);
                println!("probe region={region:?}, background size={:?}, monitor={:?}", background.inner_size(), background.current_monitor());
                let baseline = brightness(region);
                assert!(baseline > 230.0, "probe background should be bright: {baseline}");
                for cycle in 0..6 {
                    // Observe the actual desktop during re-entry, with self-capture allowed:
                    // a transient black fullscreen restore must not be hidden by DDA exclusion.
                    crate::win32::desktop_duplication::exclude_from_capture(overlay.hwnd().expect("hwnd"), false);
                    crate::win32::capture_activation::reveal(overlay.hwnd().expect("hwnd")).expect("opaque contamination probe");
                    let (ready, sampled) = observe_preparation(region);
                    ready.recv_timeout(Duration::from_secs(2)).expect("sampler ready");
                    show_overlay(&handle).expect("arm");
                    let minimum = sampled.join().expect("sampler finished");
                    assert!(minimum > 230.0, "re-entry flashed dark: {minimum}");
                    tauri::async_runtime::block_on(hide_and_settle(overlay.clone())).expect("prepare");
                    let clean = brightness(region);
                    assert!((clean - baseline).abs() < 3.0, "cycle {cycle}: baseline={baseline}, clean={clean}");
                    // Display an actual black overlay, then verify hiding restores a clean copy.
                    crate::win32::desktop_duplication::exclude_from_capture(overlay.hwnd().expect("hwnd"), false);
                    crate::win32::capture_activation::reveal(overlay.hwnd().expect("hwnd")).expect("opaque contamination probe");
                    overlay.show().expect("show");
                    std::thread::sleep(Duration::from_millis(150));
                    let dark = brightness(region);
                    assert!(dark < 20.0, "probe overlay must really be black: {dark}");
                    tauri::async_runtime::block_on(hide_and_settle(overlay.clone())).expect("hide contaminated overlay");
                    let recovered = brightness(region);
                    assert!((recovered - baseline).abs() < 3.0, "cycle {cycle}: recovered={recovered}");
                    // Preparation is a concealed visible controller, not an excluded opaque window.
                    overlay.show().expect("show concealed overlay");
                    std::thread::sleep(Duration::from_millis(80));
                    assert!(overlay.is_visible().expect("visible"));
                    let excluded = brightness(region);
                    assert!((excluded - baseline).abs() < 3.0, "concealed overlay must not flash: {excluded}");
                    let all = crate::win32::window_rects::visible_window_rects(None);
                    let rects = crate::win32::window_rects::visible_window_rects(overlay.hwnd().ok());
                    assert_eq!(all.len(), rects.len() + 1, "own overlay must be excluded from candidates");
                    tauri::async_runtime::block_on(screenshot_dismiss(handle.clone(), overlay.clone())).expect("dismiss");
                    println!("cycle {cycle}: re-entry minimum={minimum:.1}, baseline={baseline:.1}, overlay={dark:.1}, clean={clean:.1}, recovered={recovered:.1}, excluded={excluded:.1}");
                }
            }));
            let _ = sender.send(result.map_err(|_| "native capture probe failed"));
            handle.exit(0);
        });
        Ok(())
    }).build(context).expect("isolated runtime");
    app.run_return(|_, _| {});
    receiver.recv_timeout(Duration::from_secs(5)).expect("probe finished").expect("native probe passed");
}
