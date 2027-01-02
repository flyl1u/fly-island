//! Native frame and transparency of the main island HWND only.

use windows::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    Graphics::{
        Dwm::{DwmEnableBlurBehindWindow, DWM_BB_BLURREGION, DWM_BB_ENABLE, DWM_BLURBEHIND},
        Gdi::{
            CreateRectRgn, DeleteObject, RedrawWindow, HRGN, RDW_ALLCHILDREN, RDW_FRAME,
            RDW_INVALIDATE,
        },
    },
    UI::{
        Shell::{DefSubclassProc, SetWindowSubclass},
        WindowsAndMessaging::{
            FindWindowW, SetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE, GWL_STYLE, STYLESTRUCT,
            SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER,
            WM_DWMCOMPOSITIONCHANGED, WM_NCACTIVATE, WM_STYLECHANGING, WS_CAPTION,
            WS_EX_WINDOWEDGE, WS_MAXIMIZEBOX, WS_MINIMIZEBOX, WS_POPUP, WS_SYSMENU, WS_THICKFRAME,
        },
    },
};

const SUBCLASS_ID: usize = 0x4649_5354;

/// The compositor's hidden top-level window on this desktop. Its class name is a
/// Windows implementation detail. A missing window is not evidence of a restart.
pub(crate) fn compositor_pid() -> Option<u32> {
    // SAFETY: a static NUL-terminated class name, no title or foreign message.
    let hwnd = unsafe { FindWindowW(windows::core::w!("Dwm"), None) }.ok()?;
    let pid = super::process::window_process_id(hwnd);
    (pid != 0).then_some(pid)
}

// tao 0.37 keeps caption styles even with decorations=false, hiding the frame via
// WM_NCCALCSIZE. Windows can still paint it after a non-client repaint (#252).
fn frameless(style: u32) -> u32 {
    let frame = WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX;
    (style & !frame.0) | WS_POPUP.0
}

unsafe extern "system" fn subclass_proc(
    window: HWND,
    message: u32,
    wparam: WPARAM,
    mut lparam: LPARAM,
    _id: usize,
    _data: usize,
) -> LRESULT {
    if message == WM_STYLECHANGING && lparam.0 != 0 {
        // SAFETY: WM_STYLECHANGING supplies a writable STYLESTRUCT for this call.
        let styles = unsafe { &mut *(lparam.0 as *mut STYLESTRUCT) };
        // tao rewrites both words on every change to cursor passthrough.
        if wparam.0 as i32 == GWL_STYLE.0 {
            styles.styleNew = frameless(styles.styleNew);
        } else if wparam.0 as i32 == GWL_EXSTYLE.0 {
            styles.styleNew &= !WS_EX_WINDOWEDGE.0;
        }
    } else if message == WM_NCACTIVATE {
        // Windows can repaint the original caption on activation even after WS_CAPTION
        // was removed (#281). tao needs the notification for focus tracking. Passing
        // -1 tells DefWindowProc to skip just the non-client repaint.
        lparam = LPARAM(-1);
    } else if message == WM_DWMCOMPOSITIONCHANGED {
        let _ = restore_transparency(window);
    }
    // SAFETY: forward the received message with the documented WM_NCACTIVATE override.
    unsafe { DefSubclassProc(window, message, wparam, lparam) }
}

/// Run once on the thread that owns the main window, before it is shown.
pub(crate) fn install(window: HWND) -> bool {
    // SAFETY: the callback uses no reference data and lives for the window's lifetime.
    let installed =
        unsafe { SetWindowSubclass(window, Some(subclass_proc), SUBCLASS_ID, 0) }.as_bool();
    if installed {
        let (style, _) = super::window::styles(window);
        // SAFETY: only value flags on the owning thread. The task-switcher setup below
        // writes GWL_EXSTYLE through both subclasses and flushes both with SWP_FRAMECHANGED.
        unsafe { SetWindowLongPtrW(window, GWL_STYLE, frameless(style) as isize) };
    }
    super::task_switcher::hide_from_task_switcher(window) && installed
}

struct BlurRegion(HRGN);

impl Drop for BlurRegion {
    fn drop(&mut self) {
        // SAFETY: DWM copies the region during the call. We retain ownership.
        let _ = unsafe { DeleteObject(self.0.into()) };
    }
}

/// Recreate the same alpha-composited surface tao requests only at WM_CREATE.
/// This is independent of the optional glass backdrop and its capture support.
pub(crate) fn restore_transparency(window: HWND) -> bool {
    // SAFETY: value coordinates, matching tao's off-client blur region.
    let region = unsafe { CreateRectRgn(0, 0, -1, -1) };
    if region.is_invalid() {
        return false;
    }
    let region = BlurRegion(region);
    let blur = DWM_BLURBEHIND {
        dwFlags: DWM_BB_ENABLE | DWM_BB_BLURREGION,
        fEnable: true.into(),
        hRgnBlur: region.0,
        ..Default::default()
    };
    // SAFETY: the HWND belongs to this UI thread, blur and region remain live, and the
    // redraw includes the WebView children without moving, showing or focusing the stage.
    unsafe {
        let restored = DwmEnableBlurBehindWindow(window, &blur);
        let frame = SetWindowPos(
            window,
            None,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
        );
        let redraw = RedrawWindow(
            Some(window),
            None,
            None,
            RDW_INVALIDATE | RDW_FRAME | RDW_ALLCHILDREN,
        );
        restored.is_ok() && frame.is_ok() && redraw.as_bool()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::win32::{message_window, window};
    use std::cell::Cell;
    use windows::Win32::UI::WindowsAndMessaging::{
        SendMessageW, WM_NCCALCSIZE, WS_CLIPSIBLINGS, WS_EX_APPWINDOW, WS_EX_LAYERED,
        WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT,
    };

    thread_local! {
        static FRAME_UPDATES: Cell<u32> = const { Cell::new(0) };
        static ACTIVATION: Cell<Option<(usize, isize)>> = const { Cell::new(None) };
    }
    struct TestStage;

    impl message_window::WindowMessages for TestStage {
        fn handle(_: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> Option<LRESULT> {
            if message == WM_NCCALCSIZE {
                FRAME_UPDATES.set(FRAME_UPDATES.get() + 1);
            } else if message == WM_NCACTIVATE {
                ACTIVATION.set(Some((wparam.0, lparam.0)));
                return Some(LRESULT(1));
            }
            None
        }
    }

    fn with_stage(class: &str, test: impl FnOnce(HWND)) {
        let instance = message_window::module_instance().unwrap();
        message_window::register_class::<TestStage>(instance, class).unwrap();
        let hwnd = message_window::create_tool_popup_window(instance, class, "").unwrap();
        assert!(install(hwnd));
        test(hwnd);
        message_window::destroy_window(hwnd).unwrap();
        message_window::unregister_class(instance, class).unwrap();
    }

    #[test]
    fn stage_252_stays_frameless_after_tao_rewrites_both_styles() {
        with_stage("FlyIslandStageStylesTest", |hwnd| {
            let frame = WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX;
            for passthrough in [true, false, true] {
                let hit = WS_EX_TRANSPARENT | WS_EX_LAYERED;
                let mut ex = WS_EX_WINDOWEDGE | WS_EX_APPWINDOW;
                if passthrough {
                    ex |= hit;
                }
                // SAFETY: the test owns this hidden HWND and supplies only value-style flags.
                unsafe {
                    SetWindowLongPtrW(hwnd, GWL_STYLE, (frame | WS_CLIPSIBLINGS).0 as isize);
                    SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex.0 as isize);
                }
                let (style, extended) = window::styles(hwnd);
                assert_eq!(style & frame.0, 0);
                assert_ne!(style & WS_CLIPSIBLINGS.0, 0);
                assert_eq!(extended & (WS_EX_WINDOWEDGE | WS_EX_APPWINDOW).0, 0);
                assert_ne!(extended & WS_EX_TOOLWINDOW.0, 0);
                assert_eq!(extended & hit.0, ex.0 & hit.0);
            }
        });
    }

    #[test]
    fn stage_281_forwards_activation_but_suppresses_the_caption_repaint() {
        with_stage("FlyIslandStageActivationTest", |hwnd| {
            for active in [1, 0, 1, 0] {
                ACTIVATION.set(None);
                // SAFETY: Send a synchronous notification to our own hidden test window.
                let result =
                    unsafe { SendMessageW(hwnd, WM_NCACTIVATE, Some(WPARAM(active)), None) };
                assert_eq!(ACTIVATION.get(), Some((active, -1)));
                assert_eq!(result, LRESULT(1));
                assert!(!window::is_visible(hwnd));
            }
        });
    }

    #[test]
    fn stage_258_refreshes_the_frame_after_composition_loss_without_showing_it() {
        with_stage("FlyIslandStageCompositionTest", |hwnd| {
            FRAME_UPDATES.set(0);
            // SAFETY: synchronous notification to our own test window, with no pointers.
            unsafe { SendMessageW(hwnd, WM_DWMCOMPOSITIONCHANGED, None, None) };
            assert!(
                FRAME_UPDATES.get() > 0,
                "composition loss left the old frame in place"
            );
            assert!(!window::is_visible(hwnd));
        });
    }
}
