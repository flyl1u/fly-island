//! WM_DEVICECHANGE listener.
//!
//! The window procedure does one thing: forward the event to a worker thread. No
//! volume is probed there — `DeviceIoControl` on a just-plugged stick can take
//! hundreds of milliseconds, and a blocked window procedure would stall every
//! other broadcast the system sends to this thread.
//!
//! The worker coalesces a burst of notifications into one scan and repeats it once
//! shortly after an arrival, because a volume can arrive before its filesystem is
//! readable. One worker exists per running listener, so starting and stopping in
//! quick succession cannot pile up threads.

use std::{
    sync::{
        mpsc::{self, RecvTimeoutError, Sender},
        Mutex, PoisonError,
    },
    time::{Duration, Instant},
};

use tauri::{AppHandle, Emitter};
use windows::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    UI::WindowsAndMessaging::WM_CLOSE,
};

use super::devices::snapshot;
use crate::win32::{
    device_notify::{self, VolumeEvent},
    message_window::{self, WindowMessages},
};

/// Carries a full device list; the webview diffs it against its previous list.
pub(crate) const CHANGED_EVENT: &str = "external-storage-changed";

const CLASS: &str = "Fly Island External Storage Notify";
const TITLE: &str = "Fly Island External Storage";

/// A burst of arrivals within this window is answered by a single scan.
const COALESCE: Duration = Duration::from_millis(400);
/// A volume can be reported before its filesystem is ready; one repeat covers it.
const ARRIVAL_RECHECK: Duration = Duration::from_millis(1600);
/// How long the worker sleeps between checks when nothing is pending.
const IDLE: Duration = Duration::from_secs(3600);

enum Signal {
    Changed(VolumeEvent),
    Stop,
}

static APP: Mutex<Option<AppHandle>> = Mutex::new(None);
static SIGNALS: Mutex<Option<Sender<Signal>>> = Mutex::new(None);
static WINDOW: Mutex<Option<isize>> = Mutex::new(None);
static WORKER: Mutex<Option<std::thread::JoinHandle<()>>> = Mutex::new(None);

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn emit_snapshot() {
    if let Some(app) = lock(&APP).clone() {
        let _ = app.emit(CHANGED_EVENT, snapshot());
    }
}

/// Sends to the worker; a closed channel means the listener is stopping, which
/// is not an error worth reporting.
fn signal(value: Signal) {
    if let Some(sender) = lock(&SIGNALS).as_ref() {
        let _ = sender.send(value);
    }
}

struct DeviceWindow;

impl WindowMessages for DeviceWindow {
    fn handle(_window: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> Option<LRESULT> {
        if let Some(event) = device_notify::volume_event(message, wparam.0, lparam.0) {
            signal(Signal::Changed(event));
            return Some(LRESULT(1));
        }
        if message == WM_CLOSE {
            signal(Signal::Stop);
            return Some(LRESULT(0));
        }
        None
    }
}

/// Starts the listener once; later calls only refresh the device list.
pub(crate) fn start(app: AppHandle) -> Result<(), String> {
    *lock(&APP) = Some(app);
    if lock(&WORKER).is_some() {
        emit_snapshot();
        return Ok(());
    }
    let (sender, receiver) = mpsc::channel();
    *lock(&SIGNALS) = Some(sender);
    let worker = std::thread::Builder::new()
        .name("fly-island-external-storage".into())
        .spawn(move || run_worker(receiver))
        .map_err(|error| error.to_string())?;
    *lock(&WORKER) = Some(worker);
    Ok(())
}

/// Stops the listener; safe to call even when it was never started.
pub(crate) fn stop() -> Result<(), String> {
    signal(Signal::Stop);
    *lock(&APP) = None;
    let window = lock(&WINDOW).take();
    if let Some(raw) = window {
        // The message loop also exits on WM_CLOSE; this is what ends the thread
        // even when no device event ever arrived.
        let _ = message_window::post_message(HWND(raw as *mut core::ffi::c_void), WM_CLOSE);
    }
    // Joining makes a stop-then-start sequence deterministic: the next listener
    // cannot find the previous thread still holding a channel or a window class.
    let worker = lock(&WORKER).take();
    if let Some(worker) = worker {
        let _ = worker.join();
    }
    *lock(&SIGNALS) = None;
    Ok(())
}

/// Owns the hidden window for as long as the listener runs.
fn run_worker(receiver: mpsc::Receiver<Signal>) {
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
    *lock(&WINDOW) = Some(window.0 as isize);
    emit_snapshot();

    pump(&receiver);

    *lock(&WINDOW) = None;
    let _ = message_window::destroy_window(window);
    let _ = message_window::unregister_class(instance, CLASS);
}

/// Answers signals until a stop arrives, coalescing bursts into one scan.
fn pump(receiver: &mpsc::Receiver<Signal>) {
    let mut recheck: Option<Instant> = None;
    loop {
        let wait = match recheck {
            Some(at) => at.saturating_duration_since(Instant::now()),
            None => IDLE,
        };
        match receiver.recv_timeout(wait) {
            Ok(Signal::Stop) | Err(RecvTimeoutError::Disconnected) => {
                message_window::post_quit();
                return;
            }
            Ok(Signal::Changed(event)) => {
                // Drain the burst; only then touch the drives.
                while let Ok(next) = receiver.recv_timeout(COALESCE) {
                    if matches!(next, Signal::Stop) {
                        message_window::post_quit();
                        return;
                    }
                }
                emit_snapshot();
                if event == VolumeEvent::Arrived {
                    recheck = Some(Instant::now() + ARRIVAL_RECHECK);
                }
            }
            Err(RecvTimeoutError::Timeout) => {
                if recheck.is_some() {
                    recheck = None;
                    emit_snapshot();
                }
            }
        }
    }
}
