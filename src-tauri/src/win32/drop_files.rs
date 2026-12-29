//! Reading the file list off the clipboard (`CF_HDROP`) and its copy/move intent.
//!
//! The clipboard holds items owned by the process that published them; the
//! handles stay valid only while this process has the clipboard open, which is
//! what [`with_clipboard`] guarantees. Every block read is length-checked with
//! `GlobalSize` before a pointer is formed.

use std::{iter::once, path::PathBuf};

use windows::{
    core::PCWSTR,
    Win32::{
        Foundation::HGLOBAL,
        System::{
            DataExchange::{
                CloseClipboard, EmptyClipboard, GetClipboardData, IsClipboardFormatAvailable,
                GetClipboardSequenceNumber, OpenClipboard, RegisterClipboardFormatW,
            },
            Memory::{GlobalLock, GlobalSize, GlobalUnlock},
            Ole::CF_HDROP,
        },
        UI::Shell::{DragQueryFileW, HDROP},
    },
};

/// Explorer stores a DWORD here: bit 1 means "move on paste".
const DROPEFFECT_MOVE: u32 = 2;
/// `Preferred DropEffect` is a DWORD; anything shorter is not readable as one.
const DROP_EFFECT_BYTES: usize = 4;
/// Attempts to open the clipboard while another process has it.
const OPEN_ATTEMPTS: usize = 10;
const OPEN_PAUSE: std::time::Duration = std::time::Duration::from_millis(20);

/// An open clipboard. Closed exactly once, on the thread that opened it.
///
/// The field is private so only `with_clipboard` can build one: a crate-local
/// `Clipboard` value would call `CloseClipboard` without ever opening it.
pub(crate) struct Clipboard {
    _opened: (),
}

impl Drop for Clipboard {
    fn drop(&mut self) {
        // SAFETY: pairs the successful `OpenClipboard` in `with_clipboard`, on the
        // same thread because the guard never leaves it.
        let _ = unsafe { CloseClipboard() };
    }
}

/// Opens the clipboard, runs `read`, then always closes it again.
///
/// `read` must not hold on to any handle it reads: they belong to the clipboard.
pub(crate) fn with_clipboard<T>(
    read: impl FnOnce(&Clipboard) -> Result<T, String>,
) -> Result<T, String> {
    let mut last = String::new();
    for _ in 0..OPEN_ATTEMPTS {
        // SAFETY: opening the clipboard with no owner window; a success is
        // balanced by exactly one `CloseClipboard` in the guard's `Drop`.
        match unsafe { OpenClipboard(None) } {
            Ok(()) => return read(&Clipboard { _opened: () }),
            Err(error) => {
                last = error.to_string();
                std::thread::sleep(OPEN_PAUSE);
            }
        }
    }
    Err(format!("Failed to open the clipboard: {last}"))
}

pub(crate) fn sequence_number() -> u32 {
    // SAFETY: the sequence number query takes no arguments.
    unsafe { GetClipboardSequenceNumber() }
}

impl Clipboard {
    pub(crate) fn sequence(&self) -> u32 {
        sequence_number()
    }

    /// Every path the clipboard's `CF_HDROP` lists.
    ///
    /// The whole list is returned, however long: truncating it here would make a
    /// later "cut" drop files the user never saw.
    pub(crate) fn file_list(&self) -> Result<Vec<PathBuf>, String> {
        // SAFETY: a plain clipboard query; the clipboard is open on this thread.
        unsafe { IsClipboardFormatAvailable(CF_HDROP.0 as u32) }
            .map_err(|_| "The clipboard does not contain any files".to_string())?;
        // SAFETY: CF_HDROP is present, so the handle is a live HDROP owned by the
        // clipboard; it must not be freed here.
        let handle = unsafe { GetClipboardData(CF_HDROP.0 as u32) }
            .map_err(|error| format!("Cannot read the clipboard: {error}"))?;
        let drop = HDROP(handle.0);
        // SAFETY: u32::MAX asks DragQueryFileW for the item count instead of a name.
        let count = unsafe { DragQueryFileW(drop, u32::MAX, None) } as usize;
        let mut paths = Vec::with_capacity(count);
        for index in 0..count {
            // SAFETY: with no buffer this same call returns the required length.
            let length = unsafe { DragQueryFileW(drop, index as u32, None) } as usize;
            if length == 0 {
                continue;
            }
            let mut buffer = vec![0u16; length + 1];
            // SAFETY: `buffer` has room for `length` units plus the trailing NUL,
            // which is what DragQueryFileW writes.
            let written = unsafe { DragQueryFileW(drop, index as u32, Some(&mut buffer)) } as usize;
            buffer.truncate(written);
            let path = String::from_utf16(&buffer)
                .map_err(|_| "The clipboard contains an invalid file name".to_string())?;
            paths.push(PathBuf::from(path));
        }
        Ok(paths)
    }

    /// Whether the publisher asked for the files to be moved on paste.
    pub(crate) fn drop_effect_is_move(&self) -> bool {
        let name: Vec<u16> = "Preferred DropEffect\0".encode_utf16().chain(once(0)).collect();
        // SAFETY: `name` is a NUL-terminated wide string that outlives the call.
        let format = unsafe { RegisterClipboardFormatW(PCWSTR(name.as_ptr())) };
        if format == 0 {
            return false;
        }
        // SAFETY: the clipboard is open; the returned handle stays owned by it.
        let Ok(handle) = (unsafe { GetClipboardData(format) }) else {
            return false;
        };
        let memory = HGLOBAL(handle.0);
        // SAFETY: a read-only query of the block's size.
        let size = unsafe { GlobalSize(memory) };
        if size < DROP_EFFECT_BYTES {
            return false;
        }
        // SAFETY: locking a live clipboard block returns a readable pointer, and
        // the size check above proves four bytes are available.
        let pointer = unsafe { GlobalLock(memory) }.cast::<u32>();
        if pointer.is_null() {
            return false;
        }
        // SAFETY: the block is at least four bytes (checked) and GlobalLock only
        // guarantees byte alignment, so the read must be unaligned.
        let value = unsafe { pointer.read_unaligned() };
        // SAFETY: pairs the successful GlobalLock above.
        let _ = unsafe { GlobalUnlock(memory) };
        value & DROPEFFECT_MOVE != 0
    }

    /// Best-effort clear, used after a cut so the same files are not pasted twice.
    pub(crate) fn clear(&self) {
        // SAFETY: the clipboard is open on this thread; a failure leaves it as it was.
        let _ = unsafe { EmptyClipboard() };
    }
}
