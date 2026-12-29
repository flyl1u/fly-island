//! Native frame and transparency of the main island HWND only.

use std::sync::atomic::{AtomicBool, Ordering};
use windows::{
    core::PCWSTR,
    Win32::{
        Foundation::{HWND, LPARAM, LRESULT, WPARAM},
        Graphics::{
            Dwm::{DwmEnableBlurBehindWindow, DWM_BB_BLURREGION, DWM_BB_ENABLE, DWM_BLURBEHIND},
            Gdi::{
                CreateRectRgn, DeleteObject, GetDC, GetPixel, InvalidateRect, RedrawWindow,
                ReleaseDC, UpdateWindow, HRGN, RDW_ALLCHILDREN, RDW_ERASE, RDW_ERASENOW,
                RDW_FRAME, RDW_INVALIDATE,
            },
        },
        System::Threading::GetCurrentThreadId,
        UI::{
            Shell::{DefSubclassProc, SetWindowSubclass},
            WindowsAndMessaging::{
                CallNextHookEx, CBT_CREATEWNDW, CREATESTRUCTW, FindWindowW, HCBT_CREATEWND,
                HHOOK, SetWindowLongPtrW, SetWindowPos, SetWindowsHookExW, GWL_EXSTYLE, GWL_STYLE,
                STYLESTRUCT, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
                SWP_NOZORDER, WH_CBT, WM_DWMCOMPOSITIONCHANGED, WM_NCPAINT, WM_STYLECHANGED,
                WM_STYLECHANGING, WS_CAPTION, WS_EX_WINDOWEDGE, WS_MAXIMIZEBOX, WS_MINIMIZEBOX,
                WS_POPUP, WS_SYSMENU, WS_THICKFRAME,
            },
        },
    },
};

const SUBCLASS_ID: usize = 0x4649_5354;
const STAGE_WINDOW_CLASS: &str = "Tauri Window";
const STAGE_WINDOW_TITLE: &str = "fly-island";
static CREATION_GUARD_INSTALLED: AtomicBool = AtomicBool::new(false);
static STAGE_CAPTION_STRIPPED: AtomicBool = AtomicBool::new(false);
thread_local! { static NCPAINT_COUNT: std::cell::Cell<u32> = const { std::cell::Cell::new(0) }; }

/// The compositor's hidden top-level window on this desktop. Its class name is a
/// Windows implementation detail. A missing window is not evidence of a restart.
pub(crate) fn compositor_pid() -> Option<u32> {
    // SAFETY: a static NUL-terminated class name, no title or foreign message.
    let hwnd = unsafe { FindWindowW(windows::core::w!("Dwm"), None) }.ok()?;
    let pid = super::process::window_process_id(hwnd);
    (pid != 0).then_some(pid)
}

/// tao 0.37 keeps caption styles even with decorations=false, hiding the frame via
/// WM_NCCALCSIZE. Windows can still paint it after a non-client repaint (#252).
fn frameless(style: u32) -> u32 {
    let frame = WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX;
    (style & !frame.0) | WS_POPUP.0
}

fn pcwstr_eq(value: PCWSTR, expected: &str) -> bool {
    if value.is_null() {
        return false;
    }
    // SAFETY: HCBT_CREATEWND supplies NUL-terminated class/title strings for this call.
    unsafe { value.to_string() }
        .map(|actual| actual == expected)
        .unwrap_or(false)
}

/// Strip the title bar from the main stage's CREATESTRUCTW before CreateWindowExW runs.
///
/// tao 0.37 builds *every* window with WS_CAPTION and only hides the frame later in
/// WM_NCCALCSIZE. DWM caches that first captioned frame (with the "fly-island" title)
/// and resurrects it on later style/geometry/cursor-passthrough transitions (#252), so
/// post-creation erasure can only race it. Removing the style here gives DWM a caption-free
/// surface from the very first frame. Only the first matching window is touched, so the
/// decorated settings window keeps its title bar.
fn strip_caption_from_create_struct(create: &mut CREATESTRUCTW) -> bool {
    if !pcwstr_eq(create.lpszClass, STAGE_WINDOW_CLASS)
        || !pcwstr_eq(create.lpszName, STAGE_WINDOW_TITLE)
        || create.style as u32 & WS_CAPTION.0 == 0
    {
        return false;
    }
    create.style = frameless(create.style as u32) as i32;
    create.dwExStyle &= !WS_EX_WINDOWEDGE;
    true
}

unsafe extern "system" fn creation_guard_proc(
    code: i32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    if code >= 0
        && wparam.0 as u32 == HCBT_CREATEWND
        && lparam.0 != 0
        && !STAGE_CAPTION_STRIPPED.load(Ordering::Relaxed)
    {
        // SAFETY: HCBT_CREATEWND supplies a writable CBT_CREATEWNDW and CREATESTRUCTW
        // for the window being created on this thread.
        unsafe {
            let cbt = &mut *(lparam.0 as *mut CBT_CREATEWNDW);
            if !cbt.lpcs.is_null() && strip_caption_from_create_struct(&mut *cbt.lpcs) {
                STAGE_CAPTION_STRIPPED.store(true, Ordering::Relaxed);
                let style = format!("{:08x}", (*cbt.lpcs).style as u32);
                crate::app_log::event(
                    crate::app_log::Category::Window,
                    "stage_frame",
                    &[("event", "cbt_strip_caption"), ("style", &style)],
                );
            }
        }
    }
    // SAFETY: forward every CBT notification to the next hook in the chain.
    unsafe { CallNextHookEx(None, code, wparam, lparam) }
}

/// Install the thread-local CBT guard before Tauri creates its first window.
/// Returns false when already installed or when the hook could not be registered.
pub(crate) fn install_creation_guard() -> bool {
    if CREATION_GUARD_INSTALLED.swap(true, Ordering::Relaxed) {
        return false;
    }
    // SAFETY: the callback is 'static, thread-local, and only adjusts this thread's
    // CREATESTRUCTW during HCBT_CREATEWND. It stays active for the process lifetime.
    let hook: windows::core::Result<HHOOK> = unsafe {
        SetWindowsHookExW(
            WH_CBT,
            Some(creation_guard_proc),
            None,
            GetCurrentThreadId(),
        )
    };
    if hook.is_ok() {
        true
    } else {
        CREATION_GUARD_INSTALLED.store(false, Ordering::Relaxed);
        false
    }
}

/// Force DWM to recompute the non-client frame and rebuild the layered surface.
/// Geometry-neutral: no move, resize, show or focus change.
fn refresh_dwm_frame(window: HWND) -> bool {
    // SAFETY: value-only frame refresh on the owning thread; the stage geometry
    // and slide state stay untouched.
    unsafe {
        SetWindowPos(
            window,
            None,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
        )
        .is_ok()
    }
}

/// Strip any caption tao re-added and make DWM re-read the non-client frame.
/// Idempotent: returns true only when the style actually changed.
pub(crate) fn enforce_frameless(window: HWND) -> bool {
    let (style, _) = super::window::styles(window);
    let target = frameless(style);
    if target == style {
        return false;
    }
    // SAFETY: value-only style write on the owning thread.
    unsafe {
        SetWindowLongPtrW(window, GWL_STYLE, target as isize);
        let _ = RedrawWindow(
            Some(window),
            None,
            None,
            RDW_INVALIDATE | RDW_FRAME | RDW_ALLCHILDREN,
        );
    }
    refresh_dwm_frame(window)
}

/// Erase stale non-client pixels from the transparent stage surface.
///
/// tao creates the window with caption styles, and `window.show()` presents the
/// layered surface before those pixels are gone. Even after `GWL_STYLE` drops
/// the caption, `InvalidateRect` / `RedrawWindow` do not repaint a transparent
/// layered surface whose non-client region is empty, so the system-coloured
/// title bar stays composited into it. `SWP_FRAMECHANGED` is what makes DWM
/// rebuild the frame and drop those pixels (#252). Idempotent and geometry-neutral.
pub(crate) fn refresh_stage_surface(window: HWND) -> bool {
    enforce_frameless(window);
    // Must run unconditionally: on the first show the style is already frameless,
    // so enforce_frameless() alone would skip the frame rebuild.
    let frame = refresh_dwm_frame(window);
    // SAFETY: value-only redraw of the owning thread's HWND. RDW_ERASENOW forces the
    // erase synchronously; UpdateWindow flushes any queued WM_PAINT. No move, resize,
    // show or focus change, so the stage geometry and slide state stay untouched.
    unsafe {
        let invalidated = InvalidateRect(Some(window), None, true);
        let redraw = RedrawWindow(
            Some(window),
            None,
            None,
            RDW_INVALIDATE | RDW_ERASE | RDW_ERASENOW | RDW_FRAME | RDW_ALLCHILDREN,
        );
        let flushed = UpdateWindow(window);
        frame && invalidated.as_bool() && redraw.as_bool() && flushed.as_bool()
    }
}

/// Sample a point inside the stage's top band for startup diagnostics (#252).
/// Reads the screen DC so it observes what DWM actually composited, including
/// any stale caption pixels that `GetWindowLongPtrW` can no longer reveal.
pub(crate) fn stage_top_pixel(window: HWND) -> Option<u32> {
    let rect = super::window::window_rect(window)?;
    // SAFETY: value-only screen DC read; the handle is released before returning.
    unsafe {
        let dc = GetDC(None);
        if dc.is_invalid() {
            return None;
        }
        let pixel = GetPixel(dc, rect.left + 260, rect.top + 20).0;
        let _ = ReleaseDC(None, dc);
        Some(pixel)
    }
}

/// Detect the system title bar that DWM can resurrect from its cached caption frame
/// even after WM_NCPAINT is suppressed. Two points in the 44px caption band must be
/// light while a control point below the band is not, so a light wallpaper alone
/// cannot trigger a false positive.
pub(crate) fn caption_pixels_present(window: HWND) -> bool {
    let Some(rect) = super::window::window_rect(window) else {
        return false;
    };
    // SAFETY: value-only screen DC read; the handle is released before returning.
    unsafe {
        let dc = GetDC(None);
        if dc.is_invalid() {
            return false;
        }
        let light = |x, y| {
            let p = GetPixel(dc, x, y).0;
            (p & 0xFF) > 0x80 && ((p >> 8) & 0xFF) > 0xC0 && ((p >> 16) & 0xFF) > 0xC0
        };
        let hit = light(rect.left + 260, rect.top + 20)
            && light(rect.left + 520, rect.top + 20)
            && !light(rect.left + 260, rect.top + 80);
        let _ = ReleaseDC(None, dc);
        hit
    }
}

unsafe extern "system" fn subclass_proc(
    window: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    _id: usize,
    _data: usize,
) -> LRESULT {
    if message == WM_NCPAINT {
        // The stage is a borderless transparent WS_POPUP: DefWindowProc has no
        // non-client area to paint, yet during startup tao's caption styles can
        // make it composite a system title bar ("fly-island") into the layered
        // surface. tao 0.37 handles WM_NCCALCSIZE but not WM_NCPAINT, so swallowing
        // this message here removes the paint at its source instead of racing it
        // with post-show SWP_FRAMECHANGED calls (#252).
        let count = NCPAINT_COUNT.with(|c| {
            let next = c.get().saturating_add(1);
            c.set(next);
            next
        });
        if count <= 8 {
            let pixel = stage_top_pixel(window)
                .map(|p| format!("{:02x}{:02x}{:02x}", p & 0xFF, (p >> 8) & 0xFF, (p >> 16) & 0xFF))
                .unwrap_or_else(|| "none".to_string());
            let count = count.to_string();
            crate::app_log::event(
                crate::app_log::Category::Window,
                "stage_frame",
                &[("event", "wm_ncpaint"), ("count", &count), ("pixel", &pixel)],
            );
        }
        return LRESULT(0);
    }
    if message == WM_STYLECHANGING && lparam.0 != 0 {
        // SAFETY: WM_STYLECHANGING supplies a writable STYLESTRUCT for this call.
        let styles = unsafe { &mut *(lparam.0 as *mut STYLESTRUCT) };
        // tao rewrites both words on every change to cursor passthrough.
        if wparam.0 as i32 == GWL_STYLE.0 {
            styles.styleNew = frameless(styles.styleNew);
        } else if wparam.0 as i32 == GWL_EXSTYLE.0 {
            styles.styleNew &= !WS_EX_WINDOWEDGE.0;
        }
    } else if message == WM_DWMCOMPOSITIONCHANGED {
        let _ = restore_transparency(window);
    }
    // SAFETY: pass the original arguments on to the remaining subclasses and tao.
    let result = unsafe { DefSubclassProc(window, message, wparam, lparam) };
    if message == WM_STYLECHANGED {
        // tao rewrites the style words during size/passthrough changes. Even when
        // WM_STYLECHANGING stripped the caption, DWM can keep the previous caption
        // frame; rebuild it once the style change has completed (#252).
        let _ = refresh_dwm_frame(window);
    }
    result
}

/// Run once on the thread that owns the main window, before it is shown.
pub(crate) fn install(window: HWND) -> bool {
    // Even when the subclass cannot be installed (e.g. comctl32 is unavailable),
    // the caption must not survive: it paints the white title bar (#252).
    refresh_stage_surface(window);
    // SAFETY: the callback uses no reference data and lives for the window's lifetime.
    let installed =
        unsafe { SetWindowSubclass(window, Some(subclass_proc), SUBCLASS_ID, 0) }.as_bool();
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
    // A DWM restart can restore the cached caption frame along with the surface.
    enforce_frameless(window);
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
        let surface = refresh_stage_surface(window);
        restored.is_ok() && frame.is_ok() && redraw.as_bool() && surface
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

    #[test]
    fn stage_252_cbt_guard_strips_caption_before_creation_only_for_the_stage() {
        let mut create = CREATESTRUCTW {
            style: (WS_CAPTION | WS_SYSMENU | WS_CLIPSIBLINGS | WS_POPUP).0 as i32,
            lpszName: windows::core::w!("fly-island"),
            lpszClass: windows::core::w!("Tauri Window"),
            dwExStyle: WS_EX_WINDOWEDGE | WS_EX_TOOLWINDOW,
            ..Default::default()
        };
        assert!(strip_caption_from_create_struct(&mut create));
        assert_eq!(create.style as u32 & (WS_CAPTION | WS_SYSMENU).0, 0);
        assert_ne!(create.style as u32 & WS_POPUP.0, 0);
        let mut other = CREATESTRUCTW {
            style: WS_CAPTION.0 as i32,
            lpszName: windows::core::w!("fly-island 翻译"),
            lpszClass: windows::core::w!("Tauri Window"),
            ..Default::default()
        };
        assert!(!strip_caption_from_create_struct(&mut other));
        assert_ne!(other.style as u32 & WS_CAPTION.0, 0);
    }

    thread_local! { static FRAME_UPDATES: Cell<u32> = const { Cell::new(0) }; }
    struct TestStage;

    impl message_window::WindowMessages for TestStage {
        fn handle(_: HWND, message: u32, _: WPARAM, _: LPARAM) -> Option<LRESULT> {
            if message == WM_NCCALCSIZE {
                FRAME_UPDATES.set(FRAME_UPDATES.get() + 1);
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

    fn with_caption_stage(class: &str, test: impl FnOnce(HWND)) {
        let instance = message_window::module_instance().unwrap();
        message_window::register_class::<TestStage>(instance, class).unwrap();
        let hwnd = message_window::create_tool_popup_window(instance, class, "").unwrap();
        // SAFETY: the test owns this hidden HWND and writes only value-style flags.
        unsafe {
            SetWindowLongPtrW(hwnd, GWL_STYLE, (WS_CAPTION | WS_SYSMENU | WS_CLIPSIBLINGS).0 as isize);
        }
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
    fn stage_252_enforce_frameless_strips_a_restored_caption() {
        with_caption_stage("FlyIslandStageEnforceTest", |hwnd| {
            assert!(enforce_frameless(hwnd), "a restored caption must be stripped");
            let (style, _) = window::styles(hwnd);
            assert_eq!(style & WS_CAPTION.0, 0);
            assert_eq!(style & WS_SYSMENU.0, 0);
            assert_ne!(style & WS_POPUP.0, 0);
            assert!(!enforce_frameless(hwnd), "the frame refresh is idempotent");
        });
    }

    #[test]
    fn stage_252_refresh_surface_erases_a_restored_caption_without_showing_it() {
        with_caption_stage("FlyIslandStageRefreshTest", |hwnd| {
            FRAME_UPDATES.set(0);
            assert!(refresh_stage_surface(hwnd), "the surface must be erased");
            let (style, _) = window::styles(hwnd);
            assert_eq!(style & WS_CAPTION.0, 0);
            assert_eq!(style & WS_SYSMENU.0, 0);
            assert!(FRAME_UPDATES.get() > 0, "the non-client frame must be recalculated");
            assert!(!window::is_visible(hwnd), "erasing must not show the stage");
        });
    }

    #[test]
    fn stage_252_refresh_surface_rebuilds_frame_when_style_is_already_frameless() {
        with_stage("FlyIslandStageFrameRebuildTest", |hwnd| {
            let (style, _) = window::styles(hwnd);
            assert_eq!(style & WS_CAPTION.0, 0, "install must have stripped the caption");
            assert!(!enforce_frameless(hwnd), "frameless style is already clean");
            FRAME_UPDATES.set(0);
            assert!(refresh_stage_surface(hwnd), "the surface must be rebuilt");
            assert!(FRAME_UPDATES.get() > 0, "an already-frameless stage still needs SWP_FRAMECHANGED");
            assert!(!window::is_visible(hwnd), "rebuilding must not show the stage");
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
