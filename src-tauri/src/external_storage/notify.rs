//! WM_DEVICECHANGE listener. Runs on its own thread with a hidden tool window,
//! because message-only windows do not receive shell broadcasts.

use super::devices::snapshot;
use crate::win32::message_window::{self, WindowMessages};
use std::{
    ffi::c_void,
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex, PoisonError,
    },
};
use tauri::{AppHandle, Emitter};
use windows::{
    Win32::{
        Foundation::{HWND, LPARAM, LRESULT, WPARAM},
        UI::WindowsAndMessaging::{
            PostQuitMessage, DBT_DEVTYP_VOLUME, DBT_DEVICEARRIVAL, DBT_DEVICEREMOVECOMPLETE,
            DEV_BROADCAST_HDR, DEV_BROADCAST_VOLUME, WM_CLOSE, WM_DEVICECHANGE,
        },
    },
};

/// Carries a full device list; the webview diffs it against its previous list.
pub(crate) const CHANGED_EVENT: &str = "external-storage-changed";

const CLASS: &str = "Fly IslandExternal Storage Notify";
const TITLE: &str = "Fly Island External Storage";

static APP: Mutex<Option<AppHandle>> = Mutex::new(None);
static WINDOW: Mutex<Option<usize>> = Mutex::new(None);
static GENERATION: AtomicU64 = AtomicU64::new(0);

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn emit_snapshot(app: &AppHandle) {
    let _ = app.emit(CHANGED_EVENT, snapshot());
}

/// A volume can arrive before its filesystem is ready; retry after short delays so the
/// webview still sees it without polling.
fn emit_snapshot_later(app: AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(600));
        emit_snapshot(&app);
        std::thread::sleep(std::time::Duration::from_millis(1600));
        emit_snapshot(&app);
    });
}

struct DeviceWindow;

impl WindowMessages for DeviceWindow {
    fn handle(_window: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> Option<LRESULT> {
        if message == WM_DEVICECHANGE {
            let event = wparam.0 as u32;
            if event == DBT_DEVICEARRIVAL || event == DBT_DEVICEREMOVECOMPLETE {
                // SAFETY: both notifications carry a DEV_BROADCAST_HDR at lParam.
                let header = unsafe { &*(lparam.0 as *const DEV_BROADCAST_HDR) };
                if header.dbch_devicetype == DBT_DEVTYP_VOLUME {
                    // SAFETY: the header's device type identifies the struct at lParam.
                    let _volume = unsafe { &*(lparam.0 as *const DEV_BROADCAST_VOLUME) };
                    if let Some(app) = lock(&APP).clone() {
                        emit_snapshot(&app);
                        if event == DBT_DEVICEARRIVAL {
                            emit_snapshot_later(app);
                        }
                    }
                }
            }
            return Some(LRESULT(1));
        }
        if message == WM_CLOSE {
            // SAFETY: PostQuitMessage takes no pointer arguments.
            unsafe { PostQuitMessage(0) };
            return Some(LRESULT(0));
        }
        None
    }
}

/// Starts the listener once; later calls only refresh the device list.
pub(crate) fn start(app: AppHandle) -> Result<(), String> {
    let generation = GENERATION.fetch_add(1, Ordering::SeqCst);
    *lock(&APP) = Some(app.clone());
    if lock(&WINDOW).is_some() {
        emit_snapshot(&app);
        return Ok(());
    }
    let thread_app = app.clone();
    std::thread::Builder::new()
        .name("fly-island-external-storage".into())
        .spawn(move || {
            let instance = match message_window::module_instance() {
                Ok(instance) => instance,
                Err(_) => return,
            };
            if message_window::register_class::<DeviceWindow>(instance, CLASS).is_err() {
                return;
            }
            let window = match message_window::create_tool_popup_window(instance, CLASS, TITLE) {
                Ok(window) => window,
                Err(_) => {
                    let _ = message_window::unregister_class(instance, CLASS);
                    return;
                }
            };
            *lock(&WINDOW) = Some(window.0 as usize);
            emit_snapshot(&thread_app);
            message_window::run_message_loop();
            if GENERATION.load(Ordering::SeqCst) == generation {
                *lock(&WINDOW) = None;
            }
            let _ = message_window::destroy_window(window);
            let _ = message_window::unregister_class(instance, CLASS);
        })
        .map_err(|error| error.to_string())?;
    Ok(())
}

/// Stops the listener; safe to call even when it was never started.
pub(crate) fn stop() -> Result<(), String> {
    GENERATION.fetch_add(1, Ordering::SeqCst);
    let window = lock(&WINDOW).take();
    *lock(&APP) = None;
    if let Some(raw) = window {
        message_window::post_message(HWND(raw as *mut c_void), WM_CLOSE)
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}
