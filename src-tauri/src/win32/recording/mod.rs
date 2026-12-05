//! Windows-only screen capture, encoding and audio APIs.
pub(crate) mod audio;
pub(crate) mod encoder;
pub(crate) mod video;
pub(crate) mod export;
#[cfg(test)]
mod tests;

use std::{os::windows::ffi::OsStrExt, path::Path};
use windows::{core::PCWSTR, Win32::Storage::FileSystem::GetDiskFreeSpaceExW};

pub(crate) fn exclude_window(hwnd: windows::Win32::Foundation::HWND) -> Result<(), String> {
    use windows::Win32::UI::WindowsAndMessaging::{SetWindowDisplayAffinity, WDA_EXCLUDEFROMCAPTURE};
    // SAFETY: hwnd is the current process's top-level screenshot window.
    unsafe { SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE) }
        .map_err(|error| format!("Cannot keep the recording controls out of the video: {error}"))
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
