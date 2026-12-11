use windows::{
    core::w,
    Win32::{
        Foundation::{COLORREF, HWND, LPARAM, LRESULT, RECT, WPARAM},
        Graphics::{
            Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS},
            Gdi::{CombineRgn, CreateRectRgn, CreateSolidBrush, DeleteObject, FillRect, SetWindowRgn,
                HDC, RGN_DIFF, RGN_ERROR},
        },
        UI::{
            HiDpi::GetDpiForWindow,
            WindowsAndMessaging::{
                CreateWindowExW, GetClientRect, GetWindow, IsZoomed, SetLayeredWindowAttributes,
                SetWindowPos, ShowWindow, GW_HWNDPREV, HTTRANSPARENT, HWND_TOPMOST, LWA_ALPHA,
                SW_HIDE, SWP_NOACTIVATE, SWP_NOOWNERZORDER, SWP_SHOWWINDOW, WM_ERASEBKGND,
                WM_NCHITTEST, WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST,
                WS_EX_TRANSPARENT, WS_POPUP,
            },
        },
    },
};

use super::{is_topmost, message_window, window};

const CLASS: &str = "FlyIslandWindowTopmostBorder";
const COLOR: COLORREF = COLORREF(0x00eea558);

pub(super) struct Border {
    hwnd: HWND,
    region: Option<(i32, i32, i32)>,
    last_rect: Option<RECT>,
}

impl Border {
    pub(super) fn new(target: HWND) -> Option<Self> {
        let instance = message_window::module_instance().ok()?;
        // The class stays registered for subsequent pins. An already-registered class is fine.
        let _ = message_window::register_class::<BorderMessages>(instance, CLASS);
        // SAFETY: the class name is static, no pointers are passed, and the window is created on
        // this thread and kept here until it is destroyed.
        let hwnd = unsafe {
            CreateWindowExW(
                WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TOPMOST,
                w!("FlyIslandWindowTopmostBorder"), w!(""), WS_POPUP,
                0, 0, 0, 0, None, None, Some(instance), None,
            )
        }.ok()?;
        let mut border = Self { hwnd, region: None, last_rect: None };
        // SAFETY: the window was created with WS_EX_LAYERED. This enables full opacity for
        // the border pixels while its window region leaves the interior open.
        unsafe { SetLayeredWindowAttributes(hwnd, COLORREF(0), 255, LWA_ALPHA) }.ok()?;
        border.update(target);
        Some(border)
    }

    pub(super) fn hide(&mut self) {
        // SAFETY: this is the border's own window; hiding it cannot activate another window.
        let _ = unsafe { ShowWindow(self.hwnd, SW_HIDE) };
        self.invalidate_position();
    }

    pub(super) fn invalidate_position(&mut self) {
        self.last_rect = None;
    }

    pub(super) fn update(&mut self, target: HWND) {
        if !window::is_visible(target) || window::is_minimized(target) || is_cloaked(target) {
            self.hide();
            return;
        }
        let Some(mut rect) = visual_rect(target) else { self.hide(); return };
        // SAFETY: read-only queries accepting a window handle by value.
        let (dpi, maximized) = unsafe { (GetDpiForWindow(target), IsZoomed(target).as_bool()) };
        let thickness = (3 * dpi.max(96) as i32 + 48) / 96;
        if !maximized {
            rect.left -= thickness;
            rect.top -= thickness;
            rect.right += thickness;
            rect.bottom += thickness;
        }
        let width = rect.right - rect.left;
        let height = rect.bottom - rect.top;
        if width <= thickness * 2 || height <= thickness * 2 {
            self.hide();
            return;
        }
        if self.last_rect == Some(rect) && self.region == Some((width, height, thickness)) {
            return;
        }
        if self.region != Some((width, height, thickness)) {
            if !set_ring(self.hwnd, width, height, thickness) {
                self.hide();
                return;
            }
            self.region = Some((width, height, thickness));
        }
        // SAFETY: GetWindow is read-only and both SetWindowPos handles are values. Insert
        // directly above the target so windows above it can still cover the border.
        let positioned = unsafe {
            let previous = GetWindow(target, GW_HWNDPREV).ok();
            let insert = previous.filter(|hwnd| is_topmost(*hwnd)).unwrap_or(HWND_TOPMOST);
            let flags = SWP_NOACTIVATE | SWP_NOOWNERZORDER | SWP_SHOWWINDOW;
            let flags = if previous == Some(self.hwnd) {
                flags | windows::Win32::UI::WindowsAndMessaging::SWP_NOZORDER
            } else { flags };
            SetWindowPos(self.hwnd, Some(insert), rect.left, rect.top, width, height, flags)
        };
        if positioned.is_ok() {
            self.last_rect = Some(rect);
        }
    }
}

impl Drop for Border {
    fn drop(&mut self) {
        let _ = message_window::destroy_window(self.hwnd);
    }
}

fn is_cloaked(target: HWND) -> bool {
    let mut cloaked = 0u32;
    // SAFETY: the attribute writes a DWORD, matching the output size and local storage.
    let _ = unsafe { DwmGetWindowAttribute(target, DWMWA_CLOAKED,
        (&raw mut cloaked).cast(), size_of::<u32>() as u32) };
    cloaked != 0
}

fn visual_rect(target: HWND) -> Option<RECT> {
    let mut rect = RECT::default();
    // SAFETY: the attribute writes a RECT into the appropriately sized local.
    unsafe { DwmGetWindowAttribute(target, DWMWA_EXTENDED_FRAME_BOUNDS,
        (&raw mut rect).cast(), size_of::<RECT>() as u32) }
        .ok().map(|_| rect).or_else(|| window::window_rect(target))
}

fn set_ring(hwnd: HWND, width: i32, height: i32, thickness: i32) -> bool {
    // SAFETY: each created region is either deleted here or transferred to Windows on
    // successful SetWindowRgn. CombineRgn supports the destination also being an input.
    unsafe {
        let outer = CreateRectRgn(0, 0, width, height);
        if outer.is_invalid() { return false; }
        let inner = CreateRectRgn(thickness, thickness, width - thickness, height - thickness);
        let combined = !inner.is_invalid() && CombineRgn(Some(outer), Some(outer), Some(inner), RGN_DIFF) != RGN_ERROR;
        if !inner.is_invalid() { let _ = DeleteObject(inner.into()); }
        if combined && SetWindowRgn(hwnd, Some(outer), true) != 0 {
            true
        } else {
            let _ = DeleteObject(outer.into());
            false
        }
    }
}

struct BorderMessages;

impl message_window::WindowMessages for BorderMessages {
    fn handle(hwnd: HWND, message: u32, wparam: WPARAM, _: LPARAM) -> Option<LRESULT> {
        match message {
            WM_NCHITTEST => Some(LRESULT(HTTRANSPARENT as isize)),
            WM_ERASEBKGND => {
                let mut rect = RECT::default();
                // SAFETY: WM_ERASEBKGND supplies a live HDC for the duration of the callback.
                // The local RECT is writable, and only the brush created here is deleted.
                let painted = unsafe {
                    let brush = CreateSolidBrush(COLOR);
                    let painted = !brush.is_invalid() && GetClientRect(hwnd, &mut rect).is_ok()
                        && FillRect(HDC(wparam.0 as *mut _), &rect, brush) != 0;
                    if !brush.is_invalid() { let _ = DeleteObject(brush.into()); }
                    painted
                };
                Some(LRESULT(painted as isize))
            }
            _ => None,
        }
    }
}
