//! Window enumeration and queries, cursor position, foreground switching,
//! interactivity checks and messages to other applications' windows.

use windows::{
    core::BOOL,
    Win32::{
        Foundation::{HWND, LPARAM, POINT, RECT, WPARAM},
        Graphics::{
            Dwm::{DwmSetWindowAttribute, DWMWA_TRANSITIONS_FORCEDISABLED, DWMWA_USE_IMMERSIVE_DARK_MODE},
            Gdi::{ClientToScreen, GetMonitorInfoW, MonitorFromPoint, MonitorFromWindow, SetWindowRgn, MONITORINFO, MONITOR_DEFAULTTONEAREST},
        },
        System::Threading::{AttachThreadInput, GetCurrentThreadId},
        UI::{
            HiDpi::{
                SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT,
                DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
            },
            Input::KeyboardAndMouse::IsWindowEnabled,
            Shell::{Shell_NotifyIconGetRect, NOTIFYICONIDENTIFIER},
            WindowsAndMessaging::{
                AllowSetForegroundWindow, BringWindowToTop, EnumWindows, FlashWindowEx, IsGUIThread,
                FLASHWINFO, FLASHWINFO_FLAGS, FLASHW_ALL, FLASHW_STOP, FLASHW_TIMERNOFG, GetClassNameW, GetClientRect, GetCursorPos,
                GetForegroundWindow, GetWindow, GetWindowLongPtrW, GetWindowPlacement,
                GetWindowRect, GetWindowTextW, GetWindowThreadProcessId, GetAncestor, IsIconic, IsWindowVisible, SendMessageTimeoutW,
                SetForegroundWindow, ShowWindow, ShowWindowAsync, GA_ROOTOWNER, GWL_EXSTYLE, GWL_STYLE, GW_OWNER, SMTO_ABORTIFHUNG,
                SMTO_BLOCK, SMTO_ERRORONEXIT, SW_RESTORE, SW_SHOW, WINDOWPLACEMENT, WM_NULL,
                WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
            },
        },
    },
};

/// Class names are at most 256 UTF-16 units including the terminator.
const MAX_CLASS_NAME_UNITS: usize = 256;

/// Windows shell, taskbar, thumbnail-preview and snap-assist windows whose UI threads must
/// never be attached with `AttachThreadInput`: doing so while one of them is in front stalled
/// Explorer (contributor patch).
fn is_shell_or_taskbar_window(window: HWND) -> bool {
    if window.is_invalid() {
        return false;
    }
    matches!(
        class_name(window).as_str(),
        "Shell_TrayWnd"
            | "Shell_SecondaryTrayWnd"
            | "TaskListThumbnailWnd"
            | "MSTaskListWClass"
            | "ThumbnailDeviceHelperWnd"
            | "XamlExplorerHostIslandWindow"
            | "MultitaskingViewFrame"
            | "Windows.UI.Core.CoreWindow"
            | "Progman"
            | "WorkerW"
    )
}

/// Calls `visit` for every top-level window, in z-order. Fails only when the
/// enumeration itself fails.
pub(crate) fn for_each_top_level_window(mut visit: impl FnMut(HWND)) -> windows::core::Result<()> {
    unsafe extern "system" fn visit_window(window: HWND, context: LPARAM) -> BOOL {
        // SAFETY: `context` is the address of the `&mut dyn FnMut(HWND)` below.
        // EnumWindows calls back synchronously on this thread, before
        // `for_each_top_level_window` returns, so the reference is live and not
        // aliased while the callback runs.
        let visit = unsafe { &mut *(context.0 as *mut &mut dyn FnMut(HWND)) };
        visit(window);
        true.into()
    }

    let mut visit: &mut dyn FnMut(HWND) = &mut visit;
    // SAFETY: `visit_window` matches WNDENUMPROC and only reads the context
    // pointer documented above, which outlives the call.
    unsafe {
        EnumWindows(
            Some(visit_window),
            LPARAM(&mut visit as *mut &mut dyn FnMut(HWND) as isize),
        )
    }
}

/// Title of `window`, truncated to `capacity - 1` UTF-16 units; empty when the
/// window has no title or is invalid.
pub(crate) fn window_text(window: HWND, capacity: usize) -> String {
    let mut text = vec![0u16; capacity];
    // SAFETY: GetWindowTextW writes at most `text.len()` units into the buffer
    // and returns how many it wrote.
    let length = unsafe { GetWindowTextW(window, &mut text) } as usize;
    String::from_utf16_lossy(&text[..length])
}

/// Window class name of `window`; empty when the window is invalid.
pub(crate) fn class_name(window: HWND) -> String {
    let mut class = [0u16; MAX_CLASS_NAME_UNITS];
    // SAFETY: GetClassNameW writes at most `class.len()` units and returns how
    // many it wrote.
    let length = unsafe { GetClassNameW(window, &mut class) } as usize;
    String::from_utf16_lossy(&class[..length])
}

/// Whether `window` has an owner window (owned popups, dialogs and the like).
pub(crate) fn has_owner(window: HWND) -> bool {
    // SAFETY: GetWindow takes the HWND by value and fails for invalid windows.
    unsafe { GetWindow(window, GW_OWNER) }.is_ok_and(|owner| !owner.is_invalid())
}

/// The window's style and extended style bits; zero for invalid windows.
pub(crate) fn styles(window: HWND) -> (u32, u32) {
    // SAFETY: GetWindowLongPtrW takes the HWND by value and returns 0 for invalid windows.
    unsafe {
        (
            GetWindowLongPtrW(window, GWL_STYLE) as u32,
            GetWindowLongPtrW(window, GWL_EXSTYLE) as u32,
        )
    }
}

/// The top-level window that owns `window` (itself when it has no owner).
pub(crate) fn root_owner(window: HWND) -> HWND {
    // SAFETY: GetAncestor takes the HWND by value and returns null for invalid windows.
    unsafe { GetAncestor(window, GA_ROOTOWNER) }
}

/// Asks a hidden or minimized window of another app to show itself (`SW_RESTORE` when minimized,
/// else `SW_SHOW`) without waiting for its thread. Only for clients known to cope with it.
pub(crate) fn show_async(window: HWND) {
    let command = if is_minimized(window) { SW_RESTORE } else { SW_SHOW };
    // SAFETY: ShowWindowAsync takes the HWND by value, posts the request and fails for invalid
    // windows; the return value only reports the previous visibility.
    let _ = unsafe { ShowWindowAsync(window, command) };
}

/// Restored (non-minimized, non-maximized) rectangle of `window`; `None` when it
/// cannot be read.
pub(crate) fn normal_position(window: HWND) -> Option<RECT> {
    let mut placement = WINDOWPLACEMENT {
        length: std::mem::size_of::<WINDOWPLACEMENT>() as u32,
        ..Default::default()
    };
    // SAFETY: `placement` is a valid local with `length` set as the API requires.
    unsafe { GetWindowPlacement(window, &mut placement) }.ok()?;
    Some(placement.rcNormalPosition)
}

pub(crate) fn is_visible(window: HWND) -> bool {
    // SAFETY: IsWindowVisible takes the HWND by value and returns false for
    // invalid windows.
    unsafe { IsWindowVisible(window) }.as_bool()
}

pub(crate) fn is_minimized(window: HWND) -> bool {
    // SAFETY: IsIconic takes the HWND by value and returns false for invalid
    // windows.
    unsafe { IsIconic(window) }.as_bool()
}

/// The current foreground window; a null HWND when there is none.
pub(crate) fn foreground_window() -> HWND {
    // SAFETY: GetForegroundWindow takes no arguments.
    unsafe { GetForegroundWindow() }
}

/// Lets `process_id` take the foreground on its next attempt. Failure is ignored:
/// the target may still be allowed for other reasons.
pub(crate) fn allow_set_foreground_window(process_id: u32) {
    // SAFETY: AllowSetForegroundWindow takes only a process id.
    let _ = unsafe { AllowSetForegroundWindow(process_id) };
}

/// Sends `message` to `window` and waits up to `timeout_ms` for it to be
/// handled, giving up early if the target hangs or exits. Returns whether the
/// message was handled. Only for messages whose parameters are plain values.
pub(crate) fn send_message_with_timeout(
    window: HWND,
    message: u32,
    wparam: usize,
    lparam: isize,
    timeout_ms: u32,
) -> bool {
    // SAFETY: the parameters are plain integers (callers must not pass pointers
    // for messages that expect them) and no result pointer is passed.
    unsafe {
        SendMessageTimeoutW(
            window,
            message,
            WPARAM(wparam),
            LPARAM(lparam),
            SMTO_ABORTIFHUNG | SMTO_BLOCK | SMTO_ERRORONEXIT,
            timeout_ms,
            None,
        )
    }
    .0 != 0
}

/// Whether the shell currently shows a notification-area icon with `id` owned by
/// `owner`.
pub(crate) fn notify_icon_exists(owner: HWND, id: u32) -> bool {
    let identifier = NOTIFYICONIDENTIFIER {
        cbSize: std::mem::size_of::<NOTIFYICONIDENTIFIER>() as u32,
        hWnd: owner,
        uID: id,
        ..Default::default()
    };
    // SAFETY: `identifier` is a valid local with `cbSize` set; the call only
    // reads it.
    unsafe { Shell_NotifyIconGetRect(&identifier) }.is_ok()
}

/// Screen rectangle of `window`; `None` when the window is invalid.
pub(crate) fn window_rect(window: HWND) -> Option<RECT> {
    let mut rect = RECT::default();
    // SAFETY: GetWindowRect fails for invalid HWND values and writes only into
    // the valid local `rect`.
    unsafe { GetWindowRect(window, &mut rect) }.ok()?;
    Some(rect)
}

pub(crate) fn client_screen_rect(window: HWND) -> Option<RECT> {
    let mut rect = RECT::default();
    let mut origin = POINT::default();
    // SAFETY: The APIs validate the window handle and only write to the supplied RECT and POINT.
    unsafe {
        GetClientRect(window, &mut rect).ok()?;
        ClientToScreen(window, &mut origin).ok().ok()?;
    }
    Some(RECT {
        left: origin.x,
        top: origin.y,
        right: origin.x + rect.right,
        bottom: origin.y + rect.bottom,
    })
}

/// Full rectangle of the monitor `window` is mostly on (taskbar included); `None`
/// when it cannot be read.
pub(crate) fn monitor_rect(window: HWND) -> Option<RECT> {
    let mut info = MONITORINFO {
        cbSize: std::mem::size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    // SAFETY: MonitorFromWindow with DEFAULTTONEAREST always returns a monitor;
    // GetMonitorInfoW writes only into the local `info`, whose cbSize is set.
    unsafe {
        let monitor = MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST);
        GetMonitorInfoW(monitor, &mut info).as_bool().then_some(info.rcMonitor)
    }
}

struct PerMonitorV2Guard(DPI_AWARENESS_CONTEXT);

impl PerMonitorV2Guard {
    fn enter() -> Option<Self> {
        // SAFETY: updates only the calling thread's DPI awareness context; restored on drop.
        let previous = unsafe { SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
        (!previous.0.is_null()).then_some(Self(previous))
    }
}

impl Drop for PerMonitorV2Guard {
    fn drop(&mut self) {
        // SAFETY: restores the context returned by SetThreadDpiAwarenessContext on this thread.
        let _ = unsafe { SetThreadDpiAwarenessContext(self.0) };
    }
}

/// Full rectangle of the monitor under the cursor (taskbar included), or the nearest one.
pub(crate) fn cursor_monitor_rect() -> Option<RECT> {
    let _dpi = PerMonitorV2Guard::enter();
    let cursor = cursor_position()?;
    let mut info = MONITORINFO {
        cbSize: std::mem::size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    // SAFETY: MonitorFromPoint with DEFAULTTONEAREST always returns a monitor;
    // GetMonitorInfoW writes only into the local `info`, whose cbSize is set.
    unsafe {
        let monitor = MonitorFromPoint(cursor, MONITOR_DEFAULTTONEAREST);
        GetMonitorInfoW(monitor, &mut info).as_bool().then_some(info.rcMonitor)
    }
}

/// Cursor position in screen coordinates; `None` when it cannot be read (for
/// example on the secure desktop).
pub(crate) fn cursor_position() -> Option<POINT> {
    let _dpi = PerMonitorV2Guard::enter();
    let mut cursor = POINT::default();
    // SAFETY: GetCursorPos writes only into the valid local `cursor`.
    unsafe { GetCursorPos(&mut cursor) }.ok()?;
    Some(cursor)
}

/// Removes any window region so the whole window is drawn again. Returns whether
/// the call succeeded.
pub(crate) fn clear_window_region(window: HWND) -> bool {
    // SAFETY: passing no region transfers no ownership; SetWindowRgn fails for an
    // invalid HWND instead of touching memory.
    let result = unsafe { SetWindowRgn(window, None, true) };
    result != 0
}

/// Whether `window` is visible, not minimized, enabled, can be activated, and its
/// thread answers messages within 250 ms.
pub(crate) fn is_interactive(window: HWND) -> bool {
    // SAFETY: every call takes the HWND by value and fails or returns a neutral
    // value for invalid windows; SendMessageTimeoutW sends WM_NULL with zero
    // parameters and no result pointer, so nothing is read from or written to
    // caller memory.
    unsafe {
        let style = GetWindowLongPtrW(window, GWL_EXSTYLE) as u32;
        IsWindowVisible(window).as_bool()
            && !IsIconic(window).as_bool()
            && IsWindowEnabled(window).as_bool()
            && style & (WS_EX_NOACTIVATE.0 | WS_EX_TOOLWINDOW.0) == 0
            && SendMessageTimeoutW(
                window,
                WM_NULL,
                WPARAM(0),
                LPARAM(0),
                SMTO_ABORTIFHUNG | SMTO_BLOCK | SMTO_ERRORONEXIT,
                250,
                None,
            )
            .0 != 0
    }
}

/// Restores a minimized `window` to its previous size and position. Only for
/// ordinary windows such as editors and terminals; apps that hide their UI in
/// a webview should restore themselves (see messenger_activation.rs).
pub(crate) fn restore_minimized(window: HWND) {
    if is_minimized(window) {
        // SAFETY: ShowWindow takes the HWND by value and fails for invalid
        // windows; its return value only reports the previous visibility.
        let _ = unsafe { ShowWindow(window, SW_RESTORE) };
    }
}

/// Brings `window`, owned by the calling thread, to the foreground while another
/// app holds it. Windows refuses SetForegroundWindow to a process that did not get
/// the last input; attaching to the foreground thread's input state lifts that
/// without synthesizing a key press (tao's fallback taps Alt, which leaves menu
/// bars armed in the app underneath). Returns whether `window` is now in front.
pub(crate) fn activate_from_background(window: HWND) -> bool {
    let foreground = foreground_window();
    if foreground == window {
        return true;
    }
    // SAFETY: both calls take only plain values; a null HWND yields thread id 0.
    let (foreground_thread, own_thread) =
        unsafe { (GetWindowThreadProcessId(foreground, None), GetCurrentThreadId()) };
    let attach = foreground_thread != 0
        && foreground_thread != own_thread
        && !is_shell_or_taskbar_window(foreground);
    // SAFETY: AttachThreadInput takes two thread ids and a flag; each attach is
    // undone below before returning, whatever SetForegroundWindow did.
    unsafe {
        let attached = attach && AttachThreadInput(own_thread, foreground_thread, true).as_bool();
        let _ = SetForegroundWindow(window);
        if attached {
            let _ = AttachThreadInput(own_thread, foreground_thread, false);
        }
    }
    foreground_window() == window
}

/// Whether `a` and `b` are mostly on the same monitor (each counted on the one it
/// overlaps most).
pub(crate) fn share_monitor(a: HWND, b: HWND) -> bool {
    // SAFETY: MonitorFromWindow takes the HWND by value; with DEFAULTTONEAREST it
    // returns a monitor even for invalid windows and never fails.
    unsafe { MonitorFromWindow(a, MONITOR_DEFAULTTONEAREST) == MonitorFromWindow(b, MONITOR_DEFAULTTONEAREST) }
}

/// Whether `window` is already in the foreground or was just brought there.
pub(crate) fn bring_to_foreground(window: HWND) -> bool {
    // SAFETY: GetForegroundWindow takes no arguments; SetForegroundWindow takes
    // the HWND by value and fails for invalid windows.
    unsafe { GetForegroundWindow() == window || SetForegroundWindow(window).as_bool() }
}

/// Brings another app's `window` to the front from any thread of this process. Plain
/// SetForegroundWindow is refused unless this process got the last input (the island may not
/// take the focus when clicked); attaching to the foreground thread's input lifts that, as in
/// `activate_from_background`. Returns whether `window` is now in front.
pub(crate) fn force_foreground(window: HWND) -> bool {
    restore_minimized(window);
    if bring_to_foreground(window) && foreground_window() == window {
        return true;
    }
    let foreground = foreground_window();
    // SAFETY: IsGUIThread(true) gives this (worker) thread the message queue AttachThreadInput
    // needs; the other calls take only plain values, and a null HWND yields thread id 0.
    let (foreground_thread, own_thread) = unsafe {
        let _ = IsGUIThread(true);
        (GetWindowThreadProcessId(foreground, None), GetCurrentThreadId())
    };
    let attach = foreground_thread != 0
        && foreground_thread != own_thread
        && !is_shell_or_taskbar_window(foreground);
    // SAFETY: AttachThreadInput takes two thread ids and a flag; the attach is undone below
    // whatever happened. BringWindowToTop and SetForegroundWindow take the HWND by value.
    unsafe {
        let attached = attach && AttachThreadInput(own_thread, foreground_thread, true).as_bool();
        let _ = BringWindowToTop(window);
        let _ = SetForegroundWindow(window);
        if attached {
            let _ = AttachThreadInput(own_thread, foreground_thread, false);
        }
    }
    foreground_window() == window
}

/// Flashes `window`'s taskbar button until it is activated, when it cannot be brought to the front.
pub(crate) fn flash(window: HWND) {
    set_flashing(window, FLASHW_ALL | FLASHW_TIMERNOFG);
}

/// Hands the foreground back only if the island still owns it. Windows flashes the target's
/// taskbar button when it denies the transfer, so immediately clear that attention request.
pub(crate) fn return_foreground(current: HWND, previous: HWND) {
    if current != foreground_window() || !is_visible(previous) || is_minimized(previous) {
        return;
    }
    if !bring_to_foreground(previous) {
        set_flashing(previous, FLASHW_STOP);
    }
}

fn set_flashing(window: HWND, flags: FLASHWINFO_FLAGS) {
    let info = FLASHWINFO {
        cbSize: std::mem::size_of::<FLASHWINFO>() as u32,
        hwnd: window,
        dwFlags: flags,
        uCount: 0,
        dwTimeout: 0,
    };
    // SAFETY: `info` is a valid local FLASHWINFO with cbSize set; the HWND is passed by value.
    let _ = unsafe { FlashWindowEx(&info) };
}

/// Turns off the animation Windows plays when `window` is shown or hidden, so it
/// appears in place at once. Returns whether DWM accepted it.
pub(crate) fn disable_show_animation(window: HWND) -> bool {
    let disabled = BOOL::from(true);
    // SAFETY: the attribute takes a BOOL; the pointer and size describe `disabled`,
    // which lives until the call returns. An invalid HWND only makes it fail.
    unsafe {
        DwmSetWindowAttribute(
            window,
            DWMWA_TRANSITIONS_FORCEDISABLED,
            (&disabled as *const BOOL).cast(),
            std::mem::size_of::<BOOL>() as u32,
        )
    }
    .is_ok()
}

/// Draws `window`'s title bar dark or light, whatever the Windows colour mode. Only DWM is asked,
/// so the window's theme (and with it the webviews' preferred colour scheme) stays as it is.
/// Returns whether DWM accepted it.
pub(crate) fn set_dark_title_bar(window: HWND, dark: bool) -> bool {
    let value = BOOL::from(dark);
    // SAFETY: the attribute takes a BOOL; the pointer and size describe `value`,
    // which lives until the call returns. An invalid HWND only makes it fail.
    unsafe {
        DwmSetWindowAttribute(
            window,
            DWMWA_USE_IMMERSIVE_DARK_MODE,
            (&value as *const BOOL).cast(),
            std::mem::size_of::<BOOL>() as u32,
        )
    }
    .is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn invalid_windows_have_no_rect_and_are_not_interactive() {
        assert_eq!(window_rect(HWND::default()).map(|_| ()), None);
        assert!(!is_interactive(HWND::default()));
        assert!(!clear_window_region(HWND::default()));
        assert_eq!(window_text(HWND::default(), 32), "");
        assert_eq!(class_name(HWND::default()), "");
        assert!(!has_owner(HWND::default()));
        assert_eq!(normal_position(HWND::default()).map(|_| ()), None);
        assert!(!is_visible(HWND::default()));
        assert!(!notify_icon_exists(HWND::default(), 1));
        assert!(!disable_show_animation(HWND::default()));
    }

    #[test]
    fn enumeration_visits_top_level_windows_through_the_closure() {
        let mut visited = Vec::new();
        for_each_top_level_window(|window| visited.push(window)).unwrap();
        assert!(!visited.is_empty());
        assert!(visited.iter().all(|window| !window.is_invalid()));
    }
}
