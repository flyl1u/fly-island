//! Screenshot activation never attaches our input queue to a foreign application.
use windows::Win32::{
    Foundation::{HINSTANCE, HWND},
    UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowLongPtrW, IsWindow, SetForegroundWindow,
        SetLayeredWindowAttributes, SetWindowLongPtrW, ShowWindow, GWL_EXSTYLE, LWA_ALPHA,
        SW_SHOWNOACTIVATE, WS_EX_LAYERED,
    },
};
/// A zero-opacity native popup retains the hotkey's foreground grant while WebView starts.
/// It has no WebView, screenshot buffer or idle timer and is owned by the hotkey thread.
pub(crate) struct HotkeyAnchor(HWND);
impl HotkeyAnchor {
    pub(crate) fn new(instance: HINSTANCE, class: &str) -> windows::core::Result<Self> {
        use windows::{
            core::PCWSTR,
            Win32::UI::WindowsAndMessaging::{
                CreateWindowExW, GetSystemMetrics, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN,
                WS_EX_TOOLWINDOW, WS_POPUP,
            },
        };
        let class: Vec<u16> = class.encode_utf16().chain([0]).collect();
        // SAFETY: virtual desktop bounds are plain system metrics; place the invisible anchor outside them.
        let (x, y) = unsafe {
            (
                GetSystemMetrics(SM_XVIRTUALSCREEN).saturating_sub(2),
                GetSystemMetrics(SM_YVIRTUALSCREEN).saturating_sub(2),
            )
        };
        // SAFETY: class is registered on this thread; the owned popup receives no borrowed parameters.
        let window = unsafe {
            CreateWindowExW(
                WS_EX_TOOLWINDOW | WS_EX_LAYERED,
                PCWSTR(class.as_ptr()),
                windows::core::w!("Fly Island capture activation"),
                WS_POPUP,
                x,
                y,
                1,
                1,
                None,
                None,
                Some(instance),
                None,
            )
        }?;
        let anchor = Self(window);
        opacity(window, 0).map_err(|_| windows::core::Error::from_win32())?;
        Ok(anchor)
    }
    pub(crate) fn hwnd(&self) -> HWND {
        self.0
    }
}
impl Drop for HotkeyAnchor {
    fn drop(&mut self) {
        let _ = crate::win32::message_window::destroy_window(self.0);
    }
}
pub(crate) fn hide_anchor(window: HWND) {
    // SAFETY: called by the anchor's owning message thread, with no foreign window involved.
    let _ = unsafe { ShowWindow(window, windows::Win32::UI::WindowsAndMessaging::SW_HIDE) };
}
pub(crate) fn foreground_id() -> isize {
    // SAFETY: queries the current desktop without retaining any borrowed memory.
    unsafe { GetForegroundWindow().0 as isize }
}
pub(crate) fn foreground(id: isize) -> bool {
    let window = HWND(id as *mut _);
    // SAFETY: a validated HWND is passed by value. No input queues are joined or synthetic keys sent.
    unsafe {
        IsWindow(Some(window)).as_bool()
            && (GetForegroundWindow() == window || SetForegroundWindow(window).as_bool())
    }
}
pub(crate) fn return_foreground(current: isize, previous: isize) {
    super::window::return_foreground(HWND(current as *mut _), HWND(previous as *mut _));
}
fn opacity(window: HWND, alpha: u8) -> Result<(), String> {
    // SAFETY: only the caller's screenshot window is passed; layering changes no other window.
    unsafe {
        let style = GetWindowLongPtrW(window, GWL_EXSTYLE);
        SetWindowLongPtrW(window, GWL_EXSTYLE, style | WS_EX_LAYERED.0 as isize);
        SetLayeredWindowAttributes(
            window,
            windows::Win32::Foundation::COLORREF(0),
            alpha,
            LWA_ALPHA,
        )
        .map_err(|e| e.to_string())
    }
}
pub(crate) fn prepare(window: HWND) -> Result<(), String> {
    wake(window, 0)
}
/// DWM cloak keeps composition alive without exposing the native window. Unlike layered styles,
/// it survives tao's cached extended-style updates during fullscreen/show transitions.
pub(crate) fn conceal_view(window: HWND) -> Result<(), String> {
    cloak(window, true)
}
fn cloak(window: HWND, hidden: bool) -> Result<(), String> {
    use windows::{
        core::BOOL,
        Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_CLOAK},
    };
    let value = BOOL::from(hidden);
    // SAFETY: HWND belongs to the screenshot layer; a live BOOL and its exact size are passed.
    unsafe {
        DwmSetWindowAttribute(
            window,
            DWMWA_CLOAK,
            (&value as *const BOOL).cast(),
            std::mem::size_of::<BOOL>() as u32,
        )
    }
    .map_err(|e| e.to_string())
}
fn wake(window: HWND, alpha: u8) -> Result<(), String> {
    opacity(window, alpha)?;
    // SAFETY: a concealed owned window wakes its controller without exposing its unpainted contents.
    let _ = unsafe { ShowWindow(window, SW_SHOWNOACTIVATE) };
    let _ = foreground(window.0 as isize);
    Ok(())
}
pub(crate) fn reveal(window: HWND) -> Result<(), String> {
    cloak(window, false)
}
pub(crate) fn is_cloaked(window: HWND) -> bool {
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
    let mut value = 0u32;
    // SAFETY: read-only query on a live owned HWND, with the exact DWORD output size.
    unsafe {
        DwmGetWindowAttribute(
            window,
            DWMWA_CLOAKED,
            (&mut value as *mut u32).cast(),
            std::mem::size_of::<u32>() as u32,
        )
    }
    .is_ok()
        && value != 0
}
#[cfg(test)]
pub(crate) fn inspect(window: HWND) -> String {
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
    use windows::Win32::UI::WindowsAndMessaging::{GetLayeredWindowAttributes, IsWindowVisible};
    let mut alpha = 255;
    let mut flags = Default::default();
    let mut cloaked = 0u32;
    // SAFETY: read-only inspection of the live owned screenshot HWND during a desktop test.
    unsafe {
        let result = GetLayeredWindowAttributes(window, None, Some(&mut alpha), Some(&mut flags));
        let _ = DwmGetWindowAttribute(
            window,
            DWMWA_CLOAKED,
            (&mut cloaked as *mut u32).cast(),
            std::mem::size_of::<u32>() as u32,
        );
        format!(
            "alpha={alpha} layered={result:?} cloaked={cloaked} visible={} foreground={}",
            IsWindowVisible(window).as_bool(),
            GetForegroundWindow() == window
        )
    }
}
pub(crate) fn raise(window: HWND) {
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
    };
    // SAFETY: only Z-order is updated for a live owned toolbar, without moving it or taking focus.
    let _ = unsafe {
        SetWindowPos(
            window,
            Some(HWND_TOPMOST),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
        )
    };
}
#[cfg(test)]
pub(crate) fn click_test_source(id: isize, process: u32, x: i32, y: i32) -> bool {
    use windows::Win32::{
        Foundation::POINT,
        UI::{
            Input::KeyboardAndMouse::{
                GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_MOUSE, MOUSEEVENTF_LEFTDOWN,
                MOUSEEVENTF_LEFTUP, MOUSEINPUT, VK_LBUTTON,
            },
            WindowsAndMessaging::{
                GetAncestor, GetCursorPos, GetWindowThreadProcessId, SetCursorPos, WindowFromPoint,
                GA_ROOT,
            },
        },
    };
    let window = HWND(id as *mut _);
    let mut old = POINT::default();
    let mut owner = 0;
    // SAFETY: the test supplies its own child PID and HWND; input is sent only to that visible source.
    unsafe {
        GetWindowThreadProcessId(window, Some(&mut owner));
        if owner != process
            || GetAsyncKeyState(i32::from(VK_LBUTTON.0)) < 0
            || GetAncestor(WindowFromPoint(POINT { x, y }), GA_ROOT) != window
        {
            return false;
        }
        if GetCursorPos(&mut old).is_err() || SetCursorPos(x, y).is_err() {
            return false;
        }
        let event = |flags| INPUT {
            r#type: INPUT_MOUSE,
            Anonymous: INPUT_0 {
                mi: MOUSEINPUT {
                    dwFlags: flags,
                    ..Default::default()
                },
            },
        };
        let count = SendInput(
            &[event(MOUSEEVENTF_LEFTDOWN), event(MOUSEEVENTF_LEFTUP)],
            std::mem::size_of::<INPUT>() as i32,
        );
        if count == 1 {
            SendInput(
                &[event(MOUSEEVENTF_LEFTUP)],
                std::mem::size_of::<INPUT>() as i32,
            );
        }
        let mut current = POINT::default();
        if GetCursorPos(&mut current).is_ok() && current.x == x && current.y == y {
            let _ = SetCursorPos(old.x, old.y);
        }
        count == 2
    }
}
#[cfg(test)]
pub(crate) fn test_hit_root(x: i32, y: i32) -> isize {
    use windows::Win32::{
        Foundation::POINT,
        UI::WindowsAndMessaging::{GetAncestor, WindowFromPoint, GA_ROOT},
    };
    // SAFETY: read-only hit testing at the owned test surface's screen coordinates.
    unsafe { GetAncestor(WindowFromPoint(POINT { x, y }), GA_ROOT).0 as isize }
}
#[cfg(test)]
pub(crate) fn wheel_test_source(id: isize, process: u32, x: i32, y: i32, delta: i32) -> bool {
    use windows::Win32::UI::{
        Input::KeyboardAndMouse::{
            GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_MOUSE, MOUSEEVENTF_WHEEL,
            MOUSEINPUT, VK_LBUTTON,
        },
        WindowsAndMessaging::{GetWindowThreadProcessId, SetCursorPos},
    };
    let window = HWND(id as *mut _);
    let mut owner = 0;
    // SAFETY: emit actual wheel input only after verifying the visible owned HWND and PID.
    unsafe {
        GetWindowThreadProcessId(window, Some(&mut owner));
        if owner != process
            || GetAsyncKeyState(i32::from(VK_LBUTTON.0)) < 0
            || test_hit_root(x, y) != id
        {
            return false;
        }
        if SetCursorPos(x, y).is_err() {
            return false;
        }
        let event = INPUT {
            r#type: INPUT_MOUSE,
            Anonymous: INPUT_0 {
                mi: MOUSEINPUT {
                    dwFlags: MOUSEEVENTF_WHEEL,
                    mouseData: delta as u32,
                    ..Default::default()
                },
            },
        };
        SendInput(&[event], std::mem::size_of::<INPUT>() as i32) == 1
    }
}
