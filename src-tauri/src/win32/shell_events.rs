//! System-wide shell animation signals: window switching, minimize / restore and activation.
//!
//! A held DXGI Desktop Duplication session makes DWM compose every presented frame through a
//! slower path, even when the client never takes a frame (docs/investigations/glass-live-backdrop.md).
//! That cost lands on exactly the animations Windows plays when apps are switched, minimized or
//! restored. The glass capture drops its duplication while one of these signals is recent and
//! reopens it afterwards; the page keeps its last picture in the meantime.

use std::{
    sync::{atomic::AtomicBool, Mutex, MutexGuard, OnceLock, PoisonError},
    thread,
    time::{Duration, Instant},
};

use windows::Win32::{
    Foundation::HWND,
    UI::{
        Accessibility::{SetWinEventHook, UnhookWinEvent, HWINEVENTHOOK},
        WindowsAndMessaging::{
            DispatchMessageW, GetMessageW, TranslateMessage, EVENT_SYSTEM_FOREGROUND,
            EVENT_SYSTEM_MINIMIZEEND, EVENT_SYSTEM_SWITCHEND, EVENT_SYSTEM_SWITCHSTART, MSG,
            WINEVENT_OUTOFCONTEXT, WINEVENT_SKIPOWNPROCESS,
        },
    },
};

/// How long an activation or minimize signal keeps the shell considered animating.
const HOLD: Duration = Duration::from_millis(600);
/// A restore finishes with `MINIMIZEEND`; its own tail is shorter than a fresh activation's.
const RESTORE_TAIL: Duration = Duration::from_millis(300);

struct Signals {
    /// Milliseconds since [`EPOCH`] until which an animation is assumed to be running.
    hold_until_ms: u64,
    /// The Alt+Tab switcher is open; it can stay open far longer than [`HOLD`].
    switching: bool,
}

impl Signals {
    const fn new() -> Self {
        Self { hold_until_ms: 0, switching: false }
    }

    fn note(&mut self, event: u32, now_ms: u64) {
        let hold = match event {
            EVENT_SYSTEM_SWITCHSTART => {
                self.switching = true;
                HOLD
            }
            EVENT_SYSTEM_SWITCHEND => {
                self.switching = false;
                HOLD
            }
            EVENT_SYSTEM_MINIMIZEEND => RESTORE_TAIL,
            _ => HOLD,
        };
        self.hold_until_ms = now_ms.saturating_add(hold.as_millis() as u64);
    }

    fn animating(&self, now_ms: u64) -> bool {
        self.switching || now_ms < self.hold_until_ms
    }
}

static EPOCH: OnceLock<Instant> = OnceLock::new();
static STATE: Mutex<Signals> = Mutex::new(Signals::new());
static WAKE: OnceLock<fn()> = OnceLock::new();
static HOOKING: AtomicBool = AtomicBool::new(false);

fn state() -> MutexGuard<'static, Signals> {
    STATE.lock().unwrap_or_else(PoisonError::into_inner)
}

fn now_ms() -> u64 {
    let elapsed = EPOCH.get_or_init(Instant::now).elapsed().as_millis();
    u64::try_from(elapsed).unwrap_or(u64::MAX)
}

/// Whether the shell is (probably) playing an animation right now.
pub(crate) fn animations_running() -> bool {
    let now = now_ms();
    state().animating(now)
}

/// Starts delivering the signals on a message-loop thread. `wake` interrupts the glass capture's
/// wait so it can drop the duplication before the animation gets far.
pub(crate) fn start_watch(wake: fn()) {
    if HOOKING.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    let _ = WAKE.set(wake);
    EPOCH.get_or_init(Instant::now);
    if let Err(error) = thread::Builder::new().name("shell-events".into()).spawn(run) {
        eprintln!("shell event watch could not start: {error}");
    }
}

/// The hook's callback: no calls that can block, only the deadline and the wake-up.
unsafe extern "system" fn on_event(_hook: HWINEVENTHOOK, event: u32, _window: HWND, _object: i32, _child: i32, _thread: u32, _time: u32) {
    state().note(event, now_ms());
    if let Some(wake) = WAKE.get() {
        wake();
    }
}

fn run() {
    // SAFETY: `on_event` matches WINEVENTPROC. The range covers activation, menu, move, switch
    // and minimize system events; OUTOFCONTEXT delivers them to this thread's message loop, and
    // SKIPOWNPROCESS keeps the island's own windows (and their decorations) out of it.
    let hook = unsafe {
        SetWinEventHook(
            EVENT_SYSTEM_FOREGROUND,
            EVENT_SYSTEM_MINIMIZEEND,
            None,
            Some(on_event),
            0,
            0,
            WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS,
        )
    };
    if hook.is_invalid() {
        return;
    }
    let _guard = HookGuard(hook);
    let mut message = MSG::default();
    loop {
        // SAFETY: GetMessageW writes into a live local; a non-positive result is WM_QUIT or an error.
        let result = unsafe { GetMessageW(&mut message, None, 0, 0) };
        if result.0 <= 0 {
            break;
        }
        // SAFETY: `message` was filled by GetMessageW on this same thread.
        unsafe {
            let _ = TranslateMessage(&message);
            DispatchMessageW(&message);
        }
    }
}

struct HookGuard(HWINEVENTHOOK);

impl Drop for HookGuard {
    fn drop(&mut self) {
        // SAFETY: this thread installed the hook and still owns it.
        unsafe {
            let _ = UnhookWinEvent(self.0);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::UI::WindowsAndMessaging::EVENT_SYSTEM_MINIMIZESTART;

    #[test]
    fn activation_and_minimize_hold_for_the_animation() {
        let mut signals = Signals::new();
        assert!(!signals.animating(1_000));
        signals.note(EVENT_SYSTEM_MINIMIZESTART, 1_000);
        assert!(signals.animating(1_000));
        assert!(signals.animating(1_000 + HOLD.as_millis() as u64 - 1));
        assert!(!signals.animating(1_000 + HOLD.as_millis() as u64));
    }

    #[test]
    fn the_switcher_holds_until_it_closes_and_then_for_a_tail() {
        let mut signals = Signals::new();
        signals.note(EVENT_SYSTEM_SWITCHSTART, 1_000);
        assert!(signals.animating(60_000), "Alt+Tab can stay open");
        signals.note(EVENT_SYSTEM_SWITCHEND, 60_000);
        assert!(signals.animating(60_000 + HOLD.as_millis() as u64 - 1));
        assert!(!signals.animating(60_000 + HOLD.as_millis() as u64));
    }

    #[test]
    fn a_restore_tail_is_shorter_than_an_activation() {
        let mut signals = Signals::new();
        signals.note(EVENT_SYSTEM_MINIMIZEEND, 5_000);
        assert!(!signals.animating(5_000 + RESTORE_TAIL.as_millis() as u64));
        signals.note(EVENT_SYSTEM_FOREGROUND, 5_000);
        assert!(signals.animating(5_000 + RESTORE_TAIL.as_millis() as u64));
    }
}
