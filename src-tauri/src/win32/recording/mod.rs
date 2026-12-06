//! Windows-only screen capture, encoding and audio APIs.
pub(crate) mod audio;
pub(crate) mod encoder;
pub(crate) mod video;
pub(crate) mod export;
#[cfg(test)]
mod tests;

use std::{os::windows::ffi::OsStrExt, path::Path};
use windows::{core::PCWSTR, Win32::Storage::FileSystem::GetDiskFreeSpaceExW};

pub(crate) fn set_capture_exclusion(hwnd: windows::Win32::Foundation::HWND, exclude: bool) -> Result<(), String> {
    use windows::Win32::UI::WindowsAndMessaging::{SetWindowDisplayAffinity, WDA_EXCLUDEFROMCAPTURE, WDA_NONE};
    let affinity = if exclude { WDA_EXCLUDEFROMCAPTURE } else { WDA_NONE };
    // SAFETY: hwnd is the current process's top-level screenshot window.
    unsafe { SetWindowDisplayAffinity(hwnd, affinity) }.map_err(|error| error.to_string())
}

pub(crate) fn place_panel(hwnd: windows::Win32::Foundation::HWND, [left, top, right, bottom]: [i32; 4]) -> Result<(), String> {
    use windows::Win32::UI::WindowsAndMessaging::{SetWindowPos, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOOWNERZORDER, SWP_SHOWWINDOW};
    // SAFETY: hwnd is the owned recording window and the rectangle was validated in physical pixels.
    unsafe { SetWindowPos(hwnd, Some(HWND_TOPMOST), left, top, right - left, bottom - top,
        SWP_NOACTIVATE | SWP_NOOWNERZORDER | SWP_SHOWWINDOW) }.map_err(|error| error.to_string())
}

pub(crate) fn resize_panel(hwnd: windows::Win32::Foundation::HWND, width: i32, height: i32) -> Result<(), String> {
    use windows::Win32::{
        Foundation::RECT,
        Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST},
        UI::WindowsAndMessaging::{GetWindowRect, SetWindowPos, SWP_NOACTIVATE, SWP_NOZORDER},
    };
    let mut window = RECT::default();
    let mut monitor = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
    // SAFETY: this is the owned recording window, and Windows receives valid output structures.
    unsafe {
        GetWindowRect(hwnd, &mut window).map_err(|error| error.to_string())?;
        let handle = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
        let (mut x, mut y) = (window.left, window.top);
        if GetMonitorInfoW(handle, &mut monitor).as_bool() {
            let bounds = monitor.rcMonitor;
            x = x.clamp(bounds.left, (bounds.right - width).max(bounds.left));
            y = y.clamp(bounds.top, (bounds.bottom - height).max(bounds.top));
        }
        SetWindowPos(hwnd, None, x, y, width, height, SWP_NOACTIVATE | SWP_NOZORDER)
    }.map_err(|error| error.to_string())
}

pub(crate) fn wide(path: &Path) -> Vec<u16> {
    path.as_os_str().encode_wide().chain(Some(0)).collect()
}

pub(crate) fn available_space(path: &Path) -> windows::core::Result<u64> {
    let path = wide(path);
    let mut available = 0;
    // SAFETY: path is NUL-terminated, and available is valid writable storage.
    unsafe { GetDiskFreeSpaceExW(PCWSTR(path.as_ptr()), Some(&mut available), None, None) }?;
    Ok(available)
}
