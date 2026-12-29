//! WM_DEVICECHANGE listener.
//!
//! Two threads, one job each:
//!
//! - the listener owns the hidden tool window and runs its message loop. That loop
//!   is the only reason the window procedure below is ever called: a window that is
//!   created but never pumped receives nothing, which is exactly how the arrival
//!   notification once went missing.
//! - the worker coalesces a burst of notifications into one scan and repeats it
//!   once shortly after an arrival, because a volume can arrive before its
//!   filesystem is readable.
//!
//! The procedure itself only forwards: no volume is probed there, because
//! `DeviceIoControl` on a just-plugged stick can take hundreds of milliseconds and
//! a blocked procedure would stall every other broadcast the system sends to this
//! thread. One listener and one worker exist per run, so starting and stopping in
//! quick succession cannot pile up threads.

use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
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
static LISTENER: Mutex<Option<std::thread::JoinHandle<()>>> = Mutex::new(None);
/// Serialises start/stop. A stop in progress has already taken the channel and
/// thread handles; a start that ran in parallel would either be seen as already
/// running (and never install a listener) or be wiped by the old stop's cleanup.
static TRANSITION: Mutex<()> = Mutex::new(());
/// Set by `stop()` before it posts the close, so a listener still creating its
/// window exits instead of entering a loop nobody is left to end.
static STOPPING: AtomicBool = AtomicBool::new(false);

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
    fn handle(window: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> Option<LRESULT> {
        if let Some((event, mask)) = device_notify::volume_event(message, wparam.0, lparam.0) {
            // Invalidate before the coalescing delay, even when remove + insert
            // of two identical volumes produce the same final drive list.
            crate::win32::volume::invalidate(mask);
            signal(Signal::Changed(event));
            return Some(LRESULT(1));
        }
        if message == WM_CLOSE {
            signal(Signal::Stop);
            // The scan thread cannot end this loop: `PostQuitMessage` only marks
            // the calling thread's queue, and the scan worker has no loop at all.
            message_window::close_and_quit(window);
            return Some(LRESULT(0));
        }
        None
    }
}

/// Starts the listener once; later calls only refresh the device list.
pub(crate) fn start(app: AppHandle) -> Result<(), String> {
    let _transition = lock(&TRANSITION);
    *lock(&APP) = Some(app);
    if lock(&LISTENER).is_some() {
        emit_snapshot();
        return Ok(());
    }
    let (sender, receiver) = mpsc::channel();
    *lock(&SIGNALS) = Some(sender);
    STOPPING.store(false, Ordering::SeqCst);
    let listener = std::thread::Builder::new()
        .name("fly-island-external-storage".into())
        .spawn(move || run_listener(receiver))
        .map_err(|error| error.to_string())?;
    *lock(&LISTENER) = Some(listener);
    Ok(())
}

/// Stops the listener; safe to call even when it was never started.
pub(crate) fn stop() -> Result<(), String> {
    let _transition = lock(&TRANSITION);
    // Take the channel here, not after the join: a start that waited on the
    // transition lock installs its own sender afterwards and must not be wiped.
    let signals = lock(&SIGNALS).take();
    // Wake the scan thread even if the window was never created.
    if let Some(sender) = signals {
        let _ = sender.send(Signal::Stop);
    }
    *lock(&APP) = None;
    STOPPING.store(true, Ordering::SeqCst);
    let window = lock(&WINDOW).take();
    if let Some(raw) = window {
        // The message loop also exits on WM_CLOSE; this is what ends the listener
        // even when no device event ever arrived.
        let _ = message_window::post_message(HWND(raw as *mut core::ffi::c_void), WM_CLOSE);
    }
    // Joining makes a stop-then-start sequence deterministic: the next listener
    // cannot find the previous threads still holding a channel or a window class.
    let listener = lock(&LISTENER).take();
    if let Some(listener) = listener {
        let _ = listener.join();
    }
    Ok(())
}

/// Runs the window's message loop, with the scan worker behind it.
fn run_listener(receiver: mpsc::Receiver<Signal>) {
    let worker = std::thread::Builder::new()
        .name("fly-island-external-storage-scan".into())
        .spawn(move || pump(&receiver))
        .ok();
    listen();
    // Either WM_CLOSE arrived or `stop()` raced the start; the scan thread has to
    // end before this one can be joined.
    signal(Signal::Stop);
    if let Some(worker) = worker {
        let _ = worker.join();
    }
}

/// Creates the window and dispatches its messages until it is closed.
fn listen() {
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
    if STOPPING.load(Ordering::SeqCst) {
        // `stop()` ran before this window existed, so nothing was posted for it.
        message_window::close_and_quit(window);
    }
    message_window::run_message_loop();
    *lock(&WINDOW) = None;
    let _ = message_window::destroy_window(window);
    let _ = message_window::unregister_class(instance, CLASS);
}

/// Answers signals until a stop arrives, coalescing bursts into one scan.
fn pump(receiver: &mpsc::Receiver<Signal>) {
    // Whatever was already plugged in when the listener came up.
    emit_snapshot();
    let mut recheck: Option<Instant> = None;
    loop {
        let wait = match recheck {
            Some(at) => at.saturating_duration_since(Instant::now()),
            None => IDLE,
        };
        match receiver.recv_timeout(wait) {
            Ok(Signal::Stop) | Err(RecvTimeoutError::Disconnected) => return,
            Ok(Signal::Changed(event)) => {
                // Drain the burst; only then touch the drives.
                let mut arrived = event == VolumeEvent::Arrived;
                while let Ok(next) = receiver.recv_timeout(COALESCE) {
                    match next {
                        Signal::Stop => return,
                        Signal::Changed(change) => arrived |= change == VolumeEvent::Arrived,
                    }
                }
                emit_snapshot();
                if arrived {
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    /// The listener's window only hears anything because its thread runs a message
    /// loop. Without one, `WINDOW` exists and every posted message is queued for a
    /// loop that never comes — which is how device arrivals once went unnoticed.
    #[test]
    fn a_posted_close_is_dispatched_and_ends_the_loop() {
        let (done, finished) = mpsc::channel();
        let thread = std::thread::spawn(move || {
            listen();
            let _ = done.send(());
        });

        let mut raw = None;
        for _ in 0..500 {
            raw = *lock(&WINDOW);
            if raw.is_some() {
                break;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        let raw = raw.expect("the listener never created its window");

        // SAFETY: the value is the raw handle the listener stored for this window;
        // it is only used to post a message with plain parameters.
        let window = HWND(raw as *mut core::ffi::c_void);
        message_window::post_message(window, WM_CLOSE).expect("post WM_CLOSE");

        assert!(
            finished.recv_timeout(Duration::from_secs(5)).is_ok(),
            "the listener never dispatched WM_CLOSE: it is not pumping messages"
        );
        let _ = thread.join();
    }
}
