//! Shell delete: the only way to put files in the Recycle Bin.

use std::{
    os::windows::ffi::OsStrExt,
    path::PathBuf,
};

use windows::{
    core::PCWSTR,
    Win32::{
        Foundation::HWND,
        UI::Shell::{
            SHFileOperationW, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FO_DELETE,
            SHFILEOPSTRUCTW,
        },
    },
};

/// Why a delete to the Recycle Bin did not happen.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum RecycleError {
    /// The shell reported that the operation was cancelled.
    Aborted,
    /// The shell returned one of its `DE_*` codes.
    Shell(u32),
    /// The shell claimed success but a path is still there.
    StillThere,
}

impl RecycleError {
    pub(crate) fn message(self) -> &'static str {
        match self {
            Self::Aborted => "Windows cancelled the delete",
            Self::Shell(_) => "Windows could not move the files to the Recycle Bin",
            Self::StillThere => "Windows reported success, but the files are still there",
        }
    }
}

/// Moves `paths` to the Recycle Bin.
///
/// A failure is returned as an error and never downgraded to a permanent delete:
/// whether the data is unrecoverable is the user's decision, not a fallback.
pub(crate) fn delete_to_recycle_bin(paths: &[PathBuf], hwnd: Option<HWND>) -> Result<(), RecycleError> {
    if paths.is_empty() {
        return Ok(());
    }
    let mut from: Vec<u16> = Vec::new();
    for path in paths {
        // A NUL inside a path would silently cut the list short and delete the
        // wrong thing; refuse instead.
        if path.as_os_str().encode_wide().any(|unit| unit == 0) {
            return Err(RecycleError::Shell(0));
        }
        from.extend(path.as_os_str().encode_wide());
        from.push(0);
    }
    // SHFileOperationW wants a double-NUL terminated list.
    from.push(0);

    let mut operation = SHFILEOPSTRUCTW {
        hwnd: hwnd.unwrap_or_default(),
        wFunc: FO_DELETE,
        pFrom: PCWSTR(from.as_ptr()),
        pTo: PCWSTR::null(),
        fFlags: (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_NOERRORUI).0 as u16,
        ..Default::default()
    };
    // SAFETY: `from` is double-NUL terminated and outlives the call; the struct
    // and its string are only borrowed for the duration of this synchronous call.
    let result = unsafe { SHFileOperationW(&mut operation) };
    if result != 0 {
        return Err(RecycleError::Shell(result as u32));
    }
    if operation.fAnyOperationsAborted.as_bool() {
        return Err(RecycleError::Aborted);
    }
    if paths.iter().any(|path| path.exists()) {
        return Err(RecycleError::StillThere);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A NUL inside a path would cut the shell's list short and delete the wrong
    /// item, so it is refused before the call.
    #[test]
    fn an_embedded_nul_is_refused_before_the_shell_sees_it() {
        let bad = PathBuf::from("E:////a//0b.txt");
        assert!(delete_to_recycle_bin(&[bad], None).is_err());
    }

    #[test]
    fn an_empty_list_is_a_no_op() {
        assert!(delete_to_recycle_bin(&[], None).is_ok());
    }
}
