//! Shell delete: the only way to put files in the Recycle Bin.
//!
//! `SHFileOperationW` does not understand the `\\?\` verbatim paths that
//! `canonicalize` returns, and on a volume without a Recycle Bin it happily
//! performs a permanent delete while reporting success. Both ends are checked
//! here: paths are converted before they reach the shell, and the volume is
//! known to have a Recycle Bin before anything is removed.

use std::{
    ffi::OsString,
    os::windows::ffi::OsStrExt,
    path::{Path, PathBuf},
};

use windows::{
    core::PCWSTR,
    Win32::{
        Foundation::HWND,
        Storage::FileSystem::{
            GetFileAttributesW, SetFileAttributesW, FILE_ATTRIBUTE_HIDDEN,
            FILE_FLAGS_AND_ATTRIBUTES, INVALID_FILE_ATTRIBUTES,
        },
        UI::Shell::{
            SHFileOperationW, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI,
            FOF_WANTNUKEWARNING, FO_DELETE, SHFILEOPSTRUCTW,
        },
    },
};

use super::ole::shell_path;

/// Why a delete to the Recycle Bin did not happen.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum RecycleError {
    /// The shell reported that the operation was cancelled.
    Aborted,
    /// The shell returned one of its `DE_*` codes.
    Shell(u32),
    /// The shell claimed success but a path is still there.
    StillThere,
    /// This volume has no Recycle Bin; deleting here would be permanent.
    NoRecycleBin,
}

impl RecycleError {
    pub(crate) fn message(self) -> &'static str {
        match self {
            Self::Aborted => "Windows cancelled the delete",
            Self::Shell(_) => "Windows could not move the files to the Recycle Bin",
            Self::StillThere => "Windows reported success, but the files are still there",
            Self::NoRecycleBin => {
                "This device has no Recycle Bin: deleting here cannot be undone"
            }
        }
    }
}

/// Converts every path to the drive-letter form the shell accepts and refuses a
/// NUL before it can cut the shell's double-NUL list short.
fn shell_paths(paths: &[PathBuf]) -> Result<Vec<OsString>, RecycleError> {
    paths
        .iter()
        .map(|path| {
            if path.as_os_str().encode_wide().any(|unit| unit == 0) {
                return Err(RecycleError::Shell(0));
            }
            Ok(shell_path(path))
        })
        .collect()
}

/// Root of the volume holding `path`, in the form the shell sees it.
fn volume_root(path: &Path) -> Option<PathBuf> {
    let text = shell_path(path).to_string_lossy().into_owned();
    if let Some(rest) = text.strip_prefix(r"\\") {
        // A UNC share has its own Recycle Bin under the share root.
        let mut parts = rest.split('\\').filter(|part| !part.is_empty());
        let server = parts.next()?;
        let share = parts.next()?;
        return Some(PathBuf::from(format!(r"\\{server}\{share}")));
    }
    let mut characters = text.chars();
    let drive = characters.next()?;
    if drive.is_ascii_alphabetic() && characters.next() == Some(':') {
        Some(PathBuf::from(format!("{drive}:\\")))
    } else {
        None
    }
}

/// Whether Windows keeps a Recycle Bin on this volume. Removable media normally
/// do not: a `FOF_ALLOWUNDO` delete there is a permanent delete with a success
/// return code, which the island must never present as "moved to Recycle Bin".
fn has_recycle_bin(path: &Path) -> bool {
    let Some(root) = volume_root(path) else { return false };
    let bin = root.join("$Recycle.Bin");
    let wide: Vec<u16> = bin.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    // SAFETY: `wide` is NUL-terminated and borrowed only for this call.
    (unsafe { GetFileAttributesW(PCWSTR(wide.as_ptr())) }) != INVALID_FILE_ATTRIBUTES
}

/// Hides a temporary backup so it never shows up in the island's file listing.
/// A failed hide is harmless: the name is still reported on a failed rollback.
pub(crate) fn hide(path: &Path) {
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    // SAFETY: `wide` is NUL-terminated and borrowed only for these calls.
    let attributes = unsafe { GetFileAttributesW(PCWSTR(wide.as_ptr())) };
    if attributes == INVALID_FILE_ATTRIBUTES {
        return;
    }
    // SAFETY: the same NUL-terminated path is still valid; the original flags
    // are preserved so a read-only backup stays read-only.
    let _ = unsafe {
        SetFileAttributesW(
            PCWSTR(wide.as_ptr()),
            FILE_FLAGS_AND_ATTRIBUTES(attributes | FILE_ATTRIBUTE_HIDDEN.0),
        )
    };
}

/// Moves `paths` to the Recycle Bin.
///
/// A failure is returned as an error and never downgraded to a permanent delete:
/// whether the data is unrecoverable is the user's decision, not a fallback.
pub(crate) fn delete_to_recycle_bin(paths: &[PathBuf], hwnd: Option<HWND>) -> Result<(), RecycleError> {
    if paths.is_empty() {
        return Ok(());
    }
    let shell = shell_paths(paths)?;
    if shell.iter().any(|path| !has_recycle_bin(Path::new(path))) {
        return Err(RecycleError::NoRecycleBin);
    }
    let mut from: Vec<u16> = Vec::new();
    for path in shell {
        from.extend(path.encode_wide());
        from.push(0);
    }
    // SHFileOperationW wants a double-NUL terminated list.
    from.push(0);

    let mut operation = SHFILEOPSTRUCTW {
        hwnd: hwnd.unwrap_or_default(),
        wFunc: FO_DELETE,
        pFrom: PCWSTR(from.as_ptr()),
        pTo: PCWSTR::null(),
        // FOF_WANTNUKEWARNING partially overrides FOF_NOCONFIRMATION: if the
        // shell cannot recycle after all, it warns instead of quietly nuking.
        fFlags: (FOF_ALLOWUNDO
            | FOF_NOCONFIRMATION
            | FOF_NOERRORUI
            | FOF_WANTNUKEWARNING)
            .0 as u16,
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
    use std::os::windows::ffi::OsStringExt;

    /// A NUL inside a path would cut the shell's list short and delete the wrong
    /// item. Windows paths cannot normally contain one, so it is constructed as
    /// a raw wide string rather than relying on a non-existent file to fail.
    #[test]
    fn an_embedded_nul_is_refused_before_the_shell_sees_it() {
        let bad = PathBuf::from(OsString::from_wide(&[b'a' as u16, 0, b'b' as u16]));
        assert_eq!(shell_paths(&[bad]), Err(RecycleError::Shell(0)));
        assert_eq!(
            delete_to_recycle_bin(&[PathBuf::from(OsString::from_wide(&[
                b'a' as u16, 0, b'b' as u16,
            ]))], None),
            Err(RecycleError::Shell(0))
        );
    }

    /// `resolve` hands back verbatim paths. The shell rejects those with
    /// DE_INVALIDFILES, so they are converted before the delete is issued.
    #[test]
    fn verbatim_paths_become_shell_paths_before_the_delete() {
        let paths = vec![
            PathBuf::from(r"\\?\C:\a\file.txt"),
            PathBuf::from(r"\\?\UNC\server\share\b.txt"),
        ];
        assert_eq!(
            shell_paths(&paths).unwrap(),
            vec![
                OsString::from(r"C:\a\file.txt"),
                OsString::from(r"\\server\share\b.txt"),
            ]
        );
        assert_eq!(
            volume_root(Path::new(r"\\?\E:\a\file.txt")).as_deref(),
            Some(Path::new(r"E:\"))
        );
    }

    #[test]
    fn an_empty_list_is_a_no_op() {
        assert!(delete_to_recycle_bin(&[], None).is_ok());
    }

    /// Manual probe on Windows: a real file addressed by a verbatim path must
    /// actually reach the Recycle Bin. Run with `cargo test --lib
    /// probe_recycle_verbatim -- --ignored --nocapture`.
    #[test]
    #[ignore = "moves a real file to the Recycle Bin"]
    fn probe_recycle_verbatim() {
        let path = std::env::temp_dir().join(format!("fly-island-recycle-{}", std::process::id()));
        fs_write(&path);
        let verbatim = PathBuf::from(format!(r"\\?\{}", path.display()));
        println!("result={:?}", delete_to_recycle_bin(&[verbatim], None));
        println!("still there={}", path.exists());
    }

    fn fs_write(path: &Path) {
        std::fs::write(path, b"probe").unwrap();
    }

    /// Manual probe on a volume without a Recycle Bin: the delete must be
    /// refused instead of quietly becoming permanent.
    #[test]
    #[ignore = "deletes a real file if the volume has a Recycle Bin"]
    fn probe_recycle_on_removable() {
        let letter = std::env::var("FLY_PROBE_LETTER")
            .unwrap_or_else(|_| "F".into())
            .chars()
            .next()
            .expect("a drive letter");
        let path = PathBuf::from(format!(r"{letter}:\__fly_probe_recycle.txt"));
        fs_write(&path);
        let verbatim = PathBuf::from(format!(r"\\?\{}", path.display()));
        println!("has bin={}", has_recycle_bin(&verbatim));
        println!("delete={:?}", delete_to_recycle_bin(&[verbatim], None));
        println!("still there={}", path.exists());
        let _ = std::fs::remove_file(&path);
    }
}
