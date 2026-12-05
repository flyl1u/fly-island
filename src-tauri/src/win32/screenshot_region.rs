use windows::Win32::{
    Foundation::{HWND, RECT},
    Graphics::Gdi::{CombineRgn, CreateRectRgn, DeleteObject, GetWindowRgnBox, HRGN, RGN_DIFF, SetWindowRgn},
    UI::WindowsAndMessaging::GetWindowRect,
};

struct Region(HRGN);

impl Region {
    fn new([left, top, right, bottom]: [i32; 4]) -> Result<Self, String> {
        // SAFETY: only integer coordinates are passed; the new region is ours.
        let handle = unsafe { CreateRectRgn(left, top, right, bottom) };
        if handle.is_invalid() { return Err("无法分配截图窗口区域".into()); }
        Ok(Self(handle))
    }
}

impl Drop for Region {
    fn drop(&mut self) {
        // SAFETY: this region has not been transferred to the window.
        let _ = unsafe { DeleteObject(self.0.into()) };
    }
}

fn difference(window: RECT, [left, top, right, bottom]: [i32; 4]) -> Result<Region, String> {
    if left < window.left || top < window.top || right > window.right || bottom > window.bottom
        || left >= right || top >= bottom {
        return Err("截图选区超出覆盖层窗口".into());
    }
    let outer = Region::new([0, 0, window.right - window.left, window.bottom - window.top])?;
    let hole = Region::new([left - window.left, top - window.top, right - window.left, bottom - window.top])?;
    // SAFETY: both regions are live. GDI permits the destination to be a source.
    let result = unsafe { CombineRgn(Some(outer.0), Some(outer.0), Some(hole.0), RGN_DIFF) };
    if result.0 <= 1 { return Err("截图选区未留下可用的覆盖层区域".into()); }
    Ok(outer)
}

pub(crate) fn cut(window: HWND, rect: [i32; 4]) -> Result<(), String> {
    let mut bounds = RECT::default();
    // SAFETY: this is the live overlay HWND; the output storage is on the stack.
    unsafe { GetWindowRect(window, &mut bounds) }.map_err(|error| error.to_string())?;
    let region = difference(bounds, rect)?;
    // SAFETY: GDI transfers ownership of the live region only on success.
    if unsafe { SetWindowRgn(window, Some(region.0), true) } == 0 {
        return Err("无法设置长截图选区".into());
    }
    std::mem::forget(region);
    Ok(())
}

pub(crate) fn keep(window: HWND, [left, top, right, bottom]: [i32; 4]) -> Result<(), String> {
    let mut bounds = RECT::default();
    // SAFETY: this is the live overlay HWND; the output region is in window coordinates.
    unsafe { GetWindowRect(window, &mut bounds) }.map_err(|error| error.to_string())?;
    let region = Region::new([left - bounds.left, top - bounds.top, right - bounds.left, bottom - bounds.top])?;
    // SAFETY: the window owns the region only on success.
    if unsafe { SetWindowRgn(window, Some(region.0), true) } == 0 {
        return Err("Cannot display the recording controls.".into());
    }
    std::mem::forget(region);
    Ok(())
}

pub(crate) fn restore(window: HWND) -> Result<(), String> {
    let mut bounds = RECT::default();
    // SAFETY: the live overlay HWND accepts a region query and reset on its owning thread.
    unsafe {
        if GetWindowRgnBox(window, &mut bounds).0 != 0 && SetWindowRgn(window, None, true) == 0 {
            return Err("无法恢复截图覆盖层区域".into());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::Graphics::Gdi::PtInRegion;

    #[test]
    fn screenshot_hole_excludes_exact_physical_pixels_on_a_negative_origin_monitor() {
        let window = RECT { left: -1600, top: -60, right: 0, bottom: 940 };
        let region = difference(window, [-1563, -60, -12, 800]).unwrap();
        // SAFETY: the region remains live for each point query.
        let inside = |x, y| unsafe { PtInRegion(region.0, x, y).as_bool() };
        assert!(inside(36, 0));
        assert!(!inside(37, 0));
        assert!(!inside(1587, 859));
        assert!(inside(1588, 859));
        assert!(inside(1587, 860));
        assert!(!inside(1600, 859));
        assert!(difference(window, [-1600, -60, 0, 940]).is_err());
    }
}
