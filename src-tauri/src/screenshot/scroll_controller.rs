//! Keep active capture controls reachable independently of image matching work.
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use std::time::Duration;
use tauri::Manager;

pub(super) struct Controller {
    alive: Arc<AtomicBool>,
    task: tauri::async_runtime::JoinHandle<()>,
}
impl Drop for Controller {
    fn drop(&mut self) {
        self.alive.store(false, Ordering::Release);
        self.task.abort();
    }
}
impl Controller {
    pub(super) fn start(
        app: tauri::AppHandle,
        id: String,
        region: (i32, i32, i32, i32),
        panel: Option<[i32; 4]>,
    ) -> Option<Self> {
        let mut bounds = panel?;
        let alive = Arc::new(AtomicBool::new(true));
        let running = alive.clone();
        let queued = Arc::new(AtomicBool::new(false));
        // Keep the original offset between the clipped panel and its WebView
        // even when the user has dragged the native panel elsewhere.
        let viewport = app
            .get_webview_window(super::window::WINDOW_LABEL)
            .and_then(|view| super::window::screen_bounds(&view).ok())
            .map(|[x, y, w, h]| tauri::Rect {
                position: tauri::PhysicalPosition::new(x as i32 - bounds[0], y as i32 - bounds[1])
                    .into(),
                size: tauri::PhysicalSize::new(w as u32, h as u32).into(),
            });
        let task = tauri::async_runtime::spawn(async move {
            while running.load(Ordering::Acquire) {
                tokio::time::sleep(Duration::from_millis(150)).await;
                if !super::runtime::enabled()
                    || super::scroll_capture::active_id().as_deref() != Ok(id.as_str())
                {
                    break;
                }
                let view = app
                    .get_webview_window(&format!("screenshot-scroll-{id}"))
                    .or_else(|| app.get_webview_window("screenshot"));
                let Some(view) = view else {
                    let handle = app.clone();
                    let session = id.clone();
                    let result = tauri::async_runtime::spawn_blocking(move || {
                        super::scroll_capture::open_window(&handle, &session, "scroll", region)
                    })
                    .await;
                    eprintln!("scroll controller recreated: {result:?}");
                    continue;
                };
                let state = view
                    .hwnd()
                    .map_err(|e| e.to_string())
                    .and_then(crate::win32::scroll_panel::inspect);
                let damaged = match state {
                    Ok(state) if state.rendered => {
                        bounds = state.rect;
                        continue;
                    }
                    Err(error) => {
                        eprintln!("scroll controller inspection: {error}");
                        continue;
                    }
                    Ok(state) => state,
                };
                if queued.swap(true, Ordering::AcqRel) {
                    continue;
                }
                eprintln!("scroll controller unavailable: {damaged:?}; restoring {bounds:?}");
                let pending = queued.clone();
                let live = running.clone();
                let session = id.clone();
                let result = app.run_on_main_thread(move || {
                    if live.load(Ordering::Acquire)
                        && super::scroll_capture::active_id().as_deref() == Ok(session.as_str())
                    {
                        let repaired = view.hwnd().map_err(|e| e.to_string()).and_then(|hwnd| {
                            crate::win32::scroll_panel::recover(
                                hwnd,
                                bounds,
                                view.label() == "screenshot",
                            )
                        });
                        if let Some(backing) =
                            viewport.filter(|_| view.label() == super::window::WINDOW_LABEL)
                        {
                            let webview: &tauri::Webview = view.as_ref();
                            let _ = webview.set_bounds(backing);
                        }
                        eprintln!("scroll controller recovered: {repaired:?}");
                    }
                    pending.store(false, Ordering::Release);
                });
                if result.is_err() {
                    queued.store(false, Ordering::Release);
                }
            }
        });
        Some(Self { alive, task })
    }
}
