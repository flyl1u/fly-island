//! Shell delete: the only way to put files in the Recycle Bin.
//!
//! Uses `IFileOperation` with `FOFX_RECYCLEONDELETE` and `FOF_WANTNUKEWARNING`
//! rather than `SHFileOperationW`: verbatim `\\?\` paths are normalised first,
//! and a drive without a Recycle Bin (such as a USB stick or SD card) fails
//! without touching the files instead of silently permanently deleting them.

use std::{
    fs,
    os::windows::{ffi::OsStrExt, io::AsRawHandle},
    path::{Path, PathBuf},
};

use windows::{
    core::PCWSTR,
    Win32::{
        Foundation::{HANDLE, HWND},
        Storage::FileSystem::{
            FileDispositionInfo, GetFileAttributesW, GetFileInformationByHandle, SetFileAttributesW,
            SetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION, FILE_ATTRIBUTE_HIDDEN,
            FILE_DISPOSITION_INFO, INVALID_FILE_ATTRIBUTES,
        },
        System::Com::{CoCreateInstance, CLSCTX_ALL},
        UI::Shell::{
            FileOperation, IFileOperation, IShellItem, SHCreateItemFromParsingName,
            FOFX_RECYCLEONDELETE, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT,
            FOF_WANTNUKEWARNING,
        },
    },
};

use super::{com::SingleThreadedApartment, ole::shell_path};

/// A second hard link could make later writes change another file outside the managed folder.
pub(crate) fn has_single_link(file: &fs::File) -> bool {
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: file owns the handle throughout the call and info is writable for the whole struct.
    let read = unsafe { GetFileInformationByHandle(HANDLE(file.as_raw_handle()), &mut info) };
    read.is_ok() && info.nNumberOfLinks == 1
}

/// Remove exactly the opened file on close. Never retry by name if the handle lacks DELETE.
pub(crate) fn delete_open_file(file: &fs::File) -> std::io::Result<()> {
    let info = FILE_DISPOSITION_INFO { DeleteFile: true };
    // SAFETY: the borrowed handle stays open and info has the indicated class, size and lifetime.
    unsafe {
        SetFileInformationByHandle(
            HANDLE(file.as_raw_handle()),
            FileDispositionInfo,
            std::ptr::from_ref(&info).cast(),
            std::mem::size_of_val(&info) as u32,
        )
    }
    .map_err(std::io::Error::from)
}

/// Why a delete to the Recycle Bin did not happen.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum RecycleError {
    /// The shell reported that the operation was cancelled.
    Aborted,
    /// The shell returned an HRESULT failure (including drives without a Recycle Bin).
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

/// Converts a path for Shell APIs, dropping any `\\?\` verbatim prefix and rejecting embedded NULs.
fn to_shell_wide(path: &Path) -> Result<Vec<u16>, RecycleError> {
    if path.as_os_str().encode_wide().any(|unit| unit == 0) {
        return Err(RecycleError::Shell(0));
    }
    let normalized = shell_path(path);
    let mut wide: Vec<u16> = normalized.encode_wide().collect();
    if wide.contains(&0) {
        return Err(RecycleError::Shell(0));
    }
    wide.push(0);
    Ok(wide)
}

/// Moves `paths` to the Recycle Bin.
///
/// A failure is returned as an error and never downgraded to a permanent delete:
/// whether the data is unrecoverable is the user's decision, not a fallback.
pub(crate) fn delete_to_recycle_bin(paths: &[PathBuf], hwnd: Option<HWND>) -> Result<(), RecycleError> {
    if paths.is_empty() {
        return Ok(());
    }
    let wide_paths: Vec<Vec<u16>> = paths
        .iter()
        .map(|path| to_shell_wide(path))
        .collect::<Result<_, _>>()?;

    // IFileOperation requires a single-threaded apartment; fail rather than running in an MTA.
    let _apartment = SingleThreadedApartment::new()
        .map_err(|error| RecycleError::Shell(error.code().0 as u32))?;

    // SAFETY: COM is initialized in an STA on this thread and `FileOperation` is a standard shell CLSID.
    let op: IFileOperation = unsafe { CoCreateInstance(&FileOperation, None, CLSCTX_ALL) }
        .map_err(|error| RecycleError::Shell(error.code().0 as u32))?;

    if let Some(hwnd) = hwnd {
        // SAFETY: `hwnd` is an owner window handle value passed to the shell operation.
        let _ = unsafe { op.SetOwnerWindow(hwnd) };
    }

    // `FOFX_RECYCLEONDELETE` + `FOF_WANTNUKEWARNING` with `FOF_NOERRORUI` makes Windows abort
    // with an error instead of silently permanently deleting when a volume has no Recycle Bin.
    let flags = FOF_ALLOWUNDO
        | FOF_SILENT
        | FOF_NOCONFIRMATION
        | FOF_NOERRORUI
        | FOF_WANTNUKEWARNING
        | FOFX_RECYCLEONDELETE;
    // SAFETY: `op` is a live `IFileOperation` on this STA thread.
    unsafe { op.SetOperationFlags(flags) }
        .map_err(|error| RecycleError::Shell(error.code().0 as u32))?;

    for wide in &wide_paths {
        // SAFETY: `wide` is NUL-terminated and outlives the synchronous call.
        let item: IShellItem =
            unsafe { SHCreateItemFromParsingName(PCWSTR(wide.as_ptr()), None) }
                .map_err(|error| RecycleError::Shell(error.code().0 as u32))?;
        // SAFETY: `item` is a valid `IShellItem` and no progress sink is attached.
        unsafe { op.DeleteItem(&item, None) }
            .map_err(|error| RecycleError::Shell(error.code().0 as u32))?;
    }

    // SAFETY: all queued items were created cleanly on this STA thread; the call is synchronous.
    unsafe { op.PerformOperations() }
        .map_err(|error| RecycleError::Shell(error.code().0 as u32))?;

    // SAFETY: `op` has completed `PerformOperations` on this STA thread.
    let aborted = unsafe { op.GetAnyOperationsAborted() }
        .map(|flag| flag.as_bool())
        .unwrap_or(false);
    if aborted {
        return Err(RecycleError::Aborted);
    }

    if paths.iter().any(|path| fs::symlink_metadata(path).is_ok()) {
        return Err(RecycleError::StillThere);
    }
    Ok(())
}

/// Marks `path` with `FILE_ATTRIBUTE_HIDDEN` so a temporary replace backup stays out of sight.
pub(crate) fn set_hidden(path: &Path) -> Result<(), ()> {
    update_hidden(path, true)
}

/// Clears `FILE_ATTRIBUTE_HIDDEN` on `path` after a rolled-back backup is restored.
pub(crate) fn clear_hidden(path: &Path) -> Result<(), ()> {
    update_hidden(path, false)
}

fn update_hidden(path: &Path, hidden: bool) -> Result<(), ()> {
    let mut wide: Vec<u16> = path.as_os_str().encode_wide().collect();
    if wide.contains(&0) {
        return Err(());
    }
    wide.push(0);
    // SAFETY: `wide` is NUL-terminated and outlives the synchronous attribute query.
    let attrs = unsafe { GetFileAttributesW(PCWSTR(wide.as_ptr())) };
    if attrs == INVALID_FILE_ATTRIBUTES {
        return Err(());
    }
    let next = if hidden {
        attrs | FILE_ATTRIBUTE_HIDDEN.0
    } else {
        attrs & !FILE_ATTRIBUTE_HIDDEN.0
    };
    // SAFETY: `wide` is NUL-terminated and outlives the synchronous attribute update.
    unsafe { SetFileAttributesW(PCWSTR(wide.as_ptr()), windows::Win32::Storage::FileSystem::FILE_FLAGS_AND_ATTRIBUTES(next)) }
        .map_err(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A NUL inside a path would cut the shell's string short and delete the wrong
    /// item, so it is refused before the shell ever sees it.
    #[test]
    fn an_embedded_nul_is_refused_before_the_shell_sees_it() {
        let bad = PathBuf::from("E:\\a\0b.txt");
        assert_eq!(delete_to_recycle_bin(&[bad], None), Err(RecycleError::Shell(0)));
    }

    #[test]
    fn an_empty_list_is_a_no_op() {
        assert!(delete_to_recycle_bin(&[], None).is_ok());
    }

    /// `locate()` hands canonical verbatim (`\\?\`) paths to `delete_entries`; the
    /// shell only accepts drive-letter paths, so recycling a canonical path must work.
    #[test]
    fn a_verbatim_path_is_recycled_through_the_shell() {
        let dir = std::env::temp_dir().join(format!("fly-island-recycle-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("trash-me.txt");
        fs::write(&file, b"hello").unwrap();
        let verbatim = fs::canonicalize(&file).unwrap();
        assert!(verbatim.to_string_lossy().starts_with(r"\\?\"));

        let result = delete_to_recycle_bin(&[verbatim], None);
        assert!(result.is_ok(), "recycling a verbatim path failed: {result:?}");
        assert!(fs::symlink_metadata(&file).is_err());
        let _ = fs::remove_dir_all(&dir);
    }
}
