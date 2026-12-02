//! System-wide hotkeys delivered as `WM_HOTKEY` to a window.

use windows::{
    core::Result,
    Win32::{
        Foundation::HWND,
        UI::Input::KeyboardAndMouse::{
            RegisterHotKey, UnregisterHotKey, HOT_KEY_MODIFIERS, MOD_NOREPEAT,
        },
    },
};

/// Registers hotkey `id` on `window` for `key_code` with `modifiers` (`MOD_*`
/// bits). Auto-repeat is always suppressed. Fails when another application
/// already owns the combination.
pub(crate) fn register(window: HWND, id: i32, modifiers: u32, key_code: u32) -> Result<()> {
    // SAFETY: all arguments are plain values; the hotkey belongs to `window` and
    // is released by `unregister` or when the window is destroyed.
    unsafe {
        RegisterHotKey(
            Some(window),
            id,
            HOT_KEY_MODIFIERS(modifiers | MOD_NOREPEAT.0),
            key_code,
        )
    }
}

pub(crate) fn unregister(window: HWND, id: i32) -> Result<()> {
    // SAFETY: plain values only; fails harmlessly when `id` is not registered.
    unsafe { UnregisterHotKey(Some(window), id) }
}

/// Screenshot owns its release gate so holding a modifier across sessions stays usable.
pub(crate) fn register_with_release_gate(window: HWND, id: i32, modifiers: u32, key_code: u32) -> Result<()> {
    // SAFETY: same ownership as register; repeat messages are filtered by its owner.
    unsafe { RegisterHotKey(Some(window), id, HOT_KEY_MODIFIERS(modifiers), key_code) }
}

pub(crate) fn release_timer(window: HWND, id: usize, start: bool) {
    use windows::Win32::UI::WindowsAndMessaging::{KillTimer, SetTimer};
    // SAFETY: timer belongs to the caller's message window and uses no callback pointer.
    unsafe {
        if start { let _ = SetTimer(Some(window), id, 10, None); }
        else { let _ = KillTimer(Some(window), id); }
    }
}

pub(crate) fn key_down(key: u32) -> bool {
    // SAFETY: a plain virtual-key query; no keyboard state is modified.
    unsafe { windows::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState(key as i32) < 0 }
}
