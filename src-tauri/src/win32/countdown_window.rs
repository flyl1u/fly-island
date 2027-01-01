//! Small non-activating countdown card shown before a delayed screenshot freezes the screen.
//! Drawn natively so it costs no WebView and never appears in the captured frame.

use std::sync::{atomic::{AtomicBool, Ordering}, Mutex, PoisonError};
use std::time::{Duration, Instant};

use windows::{
    core::PCWSTR,
    Win32::{
        Foundation::{COLORREF, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM},
        Graphics::Gdi::{
            BeginPaint, CreateSolidBrush, DeleteObject, EndPaint, FillRect, GetMonitorInfoW, GetStockObject,
            InvalidateRect, MonitorFromPoint, SelectObject, SetBkMode, SetTextColor, DrawTextW, UpdateWindow,
            PAINTSTRUCT, MONITORINFO, MONITOR_DEFAULTTONEAREST, TRANSPARENT,
            DT_CENTER, DT_VCENTER, DT_SINGLELINE, DEFAULT_GUI_FONT,
        },
        UI::WindowsAndMessaging::{
            DestroyWindow, DispatchMessageW, GetClientRect, GetWindowTextLengthW, GetWindowTextW,
            IsWindow, KillTimer, PeekMessageW, SetTimer, SetWindowDisplayAffinity,
            SetWindowPos, SetWindowTextW, ShowWindow, TranslateMessage, HWND_TOPMOST,
            MSG, PM_REMOVE, SWP_NOACTIVATE, SW_SHOWNOACTIVATE, WM_DESTROY, WM_KEYDOWN,
            WM_LBUTTONDOWN, WM_PAINT, WM_TIMER, WDA_EXCLUDEFROMCAPTURE,
        },
    },
};

use super::message_window::{self, WindowMessages};

const CLASS: &str = "Fly Island Screenshot Countdown";
const TIMER_ID: usize = 1;

struct DrawState {
    deadline: Instant,
    template: String,
    cancelled: bool,
}

static STATE: Mutex<Option<DrawState>> = Mutex::new(None);

fn lock_state() -> std::sync::MutexGuard<'static, Option<DrawState>> {
    STATE.lock().unwrap_or_else(PoisonError::into_inner)
}

fn set_title(hwnd: HWND, text: &str) {
    let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
    // SAFETY: `wide` is NUL-terminated and valid for the duration of the call.
    unsafe {
        let _ = SetWindowTextW(hwnd, PCWSTR(wide.as_ptr()));
        let _ = InvalidateRect(Some(hwnd), None, false);
    }
}

struct CountdownMessages;

impl WindowMessages for CountdownMessages {
    fn handle(hwnd: HWND, message: u32, wparam: WPARAM, _: LPARAM) -> Option<LRESULT> {
        match message {
            WM_TIMER if wparam.0 == TIMER_ID => {
                let text = {
                    let mut guard = lock_state();
                    let state = guard.as_mut()?;                    let now = Instant::now();
                    if state.cancelled || now >= state.deadline {
                        None
                    } else {
                        let seconds = state.deadline.saturating_duration_since(now).as_secs_f64().ceil() as u64;
                        Some(state.template.replace("{n}", &seconds.to_string()))
                    }
                };
                match text {
                    Some(text) => set_title(hwnd, &text),
                    None => {
                        // SAFETY: `hwnd` is the live window owned by this window thread.
                        unsafe { let _ = DestroyWindow(hwnd); }
                    }
                }
                Some(LRESULT(0))
            }
            WM_LBUTTONDOWN => {
                if let Some(state) = lock_state().as_mut() { state.cancelled = true; }
                // SAFETY: `hwnd` is the live window that received this mouse message.
                unsafe { let _ = DestroyWindow(hwnd); }
                Some(LRESULT(0))
            }
            WM_KEYDOWN if wparam.0 == 0x1B => {
                if let Some(state) = lock_state().as_mut() { state.cancelled = true; }
                // SAFETY: `hwnd` is the live window that received this key message.
                unsafe { let _ = DestroyWindow(hwnd); }
                Some(LRESULT(0))
            }
            WM_PAINT => {
                let mut ps = PAINTSTRUCT::default();
                let mut rect = RECT::default();
                // SAFETY: standard BeginPaint / GDI drawing on the window's own thread, resources released below.
                unsafe {
                    let hdc = BeginPaint(hwnd, &mut ps);
                    let _ = GetClientRect(hwnd, &mut rect);
                    let brush = CreateSolidBrush(COLORREF(0x002B2524));
                    let _ = FillRect(hdc, &rect, brush);
                    let _ = DeleteObject(brush.into());
                    SetTextColor(hdc, COLORREF(0x00F2F2F4));
                    SetBkMode(hdc, TRANSPARENT);
                    let font = GetStockObject(DEFAULT_GUI_FONT);
                    let previous = SelectObject(hdc, font);
                    let length = GetWindowTextLengthW(hwnd);
                    if length > 0 {
                        let mut buffer = vec![0u16; length as usize + 1];
                        let count = GetWindowTextW(hwnd, &mut buffer);
                        let mut text: Vec<u16> = buffer[..count.max(0) as usize].to_vec();
                        text.push(0);
                        DrawTextW(hdc, &mut text, &mut rect, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
                    }
                    let _ = SelectObject(hdc, previous);
                    let _ = EndPaint(hwnd, &ps);
                }
                Some(LRESULT(0))
            }
            WM_DESTROY => {
                // SAFETY: timer belongs to this window.
                unsafe { let _ = KillTimer(Some(hwnd), TIMER_ID); }
                Some(LRESULT(0))
            }
            _ => None,
        }
    }
}

fn work_area() -> RECT {
    let origin = crate::win32::window::cursor_position().unwrap_or(POINT { x: 0, y: 0 });
    let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
    // SAFETY: MonitorFromPoint with DEFAULTTONEAREST returns a valid monitor handle; MONITORINFO is initialized with cbSize.
    unsafe {
        let monitor = MonitorFromPoint(origin, MONITOR_DEFAULTTONEAREST);
        if GetMonitorInfoW(monitor, &mut info).as_bool() { return info.rcWork; }
    }
    RECT { left: 0, top: 0, right: 1920, bottom: 1040 }
}

/// Blocks the calling thread until `seconds` elapse (`true`) or the user cancels (`false`).
pub(crate) fn run(template: &str, seconds: u32, external_cancel: &AtomicBool) -> bool {
    *lock_state() = Some(DrawState {
        deadline: Instant::now() + Duration::from_secs(seconds.clamp(1, 60) as u64),
        template: template.to_string(),
        cancelled: false,
    });
    let instance = match message_window::module_instance() {
        Ok(instance) => instance,
        Err(_) => { *lock_state() = None; return false; }
    };
    let _ = message_window::register_class::<CountdownMessages>(instance, CLASS);
    let Ok(hwnd) = message_window::create_tool_popup_window(instance, CLASS, "Screenshot") else {
        *lock_state() = None;
        return false;
    };
    let work = work_area();
    let (width, height, margin) = (340i32, 52i32, 28i32);
    let x = work.right - width - margin;
    let y = work.bottom - height - margin;
    // SAFETY: `hwnd` is a valid window created on this thread; positions and font are owned or stock GDI objects.
    unsafe {
        let _ = SetWindowPos(hwnd, Some(HWND_TOPMOST), x, y, width, height, SWP_NOACTIVATE);
        let _ = SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE);
        let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
        let _ = UpdateWindow(hwnd);
        SetTimer(Some(hwnd), TIMER_ID, 100, None);
    }
    set_title(hwnd, &template.replace("{n}", &seconds.to_string()));

    let mut msg = MSG::default();
    // SAFETY: `hwnd` belongs to this thread; IsWindow checks before pumping its messages.
    while unsafe { IsWindow(Some(hwnd)) }.as_bool() && !external_cancel.load(Ordering::Acquire) {
        // SAFETY: standard thread-local message pump; messages belong to this window thread.
        unsafe {
            while PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE).as_bool() {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
        if lock_state().as_ref().is_none_or(|state| state.cancelled) {
            // SAFETY: `hwnd` was created on this thread and IsWindow was just observed or checked by OS handle.
            unsafe { let _ = DestroyWindow(hwnd); }
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    let cancelled = lock_state().as_ref().is_none_or(|state| state.cancelled) || external_cancel.load(Ordering::Acquire);
    // SAFETY: `hwnd` handle is valid only if IsWindow confirms the window still exists on this thread.
    if unsafe { IsWindow(Some(hwnd)) }.as_bool() {
        // SAFETY: window exists on this thread as confirmed by IsWindow above.
        unsafe { let _ = DestroyWindow(hwnd); }
    }
    *lock_state() = None;
    !cancelled
}
