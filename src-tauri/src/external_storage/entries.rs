//! Directory listing and file operations, confined to a discovered external volume.
//!
//! Every command resolves its paths again at call time: a drive letter can be
//! reused after a replug, so a cached root is never trusted.

use super::devices::{snapshot, ExternalDevice};
use crate::win32::ole::shell_path;
use serde::Serialize;
use std::{
    fs,
    iter::once,
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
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

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalEntry {
    /// Path relative to the volume root, always with `/` separators.
    pub path: String,
    pub name: String,
    pub is_dir: bool,
    pub size: u64,
    /// Unix milliseconds; 0 when the timestamp is unavailable.
    pub modified: i64,
}

const MAX_ENTRIES: usize = 5000;

/// Rejects absolute paths, parent segments and drive prefixes before joining.
fn normalize_relative(relative: &str) -> Result<PathBuf, String> {
    let mut path = PathBuf::new();
    for part in relative.split(['/', '\\']) {
        match part {
            "" | "." => continue,
            ".." => return Err("Paths outside the external storage are not allowed".into()),
            value if value.contains(':') => {
                return Err("Absolute paths are not allowed".into());
            }
            value => path.push(value),
        }
    }
    Ok(path)
}

fn canonical_root(device: &ExternalDevice) -> Result<PathBuf, String> {
    Path::new(&device.root)
        .canonicalize()
        .map_err(|error| format!("The external storage is not available: {error}"))
}

fn device_by_id(device_id: &str) -> Result<ExternalDevice, String> {
    snapshot()
        .devices
        .into_iter()
        .find(|device| device.id == device_id)
        .ok_or_else(|| "The external storage is no longer connected".to_string())
}

/// Resolves a relative path to a canonical path inside the still-connected volume.
pub(crate) fn resolve(device_id: &str, relative: &str) -> Result<(ExternalDevice, PathBuf), String> {
    let device = device_by_id(device_id)?;
    let root = canonical_root(&device)?;
    let target = root.join(normalize_relative(relative)?);
    let canonical = target
        .canonicalize()
        .map_err(|error| format!("The path is not available: {error}"))?;
    if !canonical.starts_with(&root) {
        return Err("Paths outside the external storage are not allowed".into());
    }
    Ok((device, canonical))
}

/// Absolute paths for a batch of relative ones, all verified to be on the volume.
pub(crate) fn resolve_many(device_id: &str, relatives: &[String]) -> Result<(ExternalDevice, Vec<PathBuf>), String> {
    let device = device_by_id(device_id)?;
    let root = canonical_root(&device)?;
    let mut paths = Vec::with_capacity(relatives.len());
    for relative in relatives {
        let target = root.join(normalize_relative(relative)?);
        let canonical = target
            .canonicalize()
            .map_err(|error| format!("The path is not available: {error}"))?;
        if !canonical.starts_with(&root) {
            return Err("Paths outside the external storage are not allowed".into());
        }
        paths.push(canonical);
    }
    Ok((device, paths))
}

fn relative_string(root: &Path, path: &Path) -> String {
    // A drive root canonicalises to `\\?\E:` with no trailing separator, so
    // `strip_prefix` leaves one behind; drop it or every entry path starts with "/".
    path.strip_prefix(root)
        .unwrap_or(path)
        .to_string_lossy()
        .trim_start_matches(['\\', '/'])
        .replace('\\', "/")
}

pub(crate) fn list_entries(device_id: &str, relative: &str) -> Result<Vec<ExternalEntry>, String> {
    let (device, directory) = resolve(device_id, relative)?;
    // Entry paths are relative to the volume, not to the folder being listed:
    // the webview hands them straight back to the next command, which resolves
    // them from the root. Using `directory` here made one level of nesting the
    // deepest the island could open.
    let root = canonical_root(&device)?;
    if !directory.is_dir() {
        return Err("This is not a folder".into());
    }
    let mut entries = Vec::new();
    for item in fs::read_dir(&directory).map_err(|error| format!("Cannot read the folder: {error}"))? {
        let item = match item {
            Ok(item) => item,
            Err(_) => continue,
        };
        let name = item.file_name().to_string_lossy().into_owned();
        let metadata = match item.metadata() {
            Ok(metadata) => metadata,
            Err(_) => continue,
        };
        let modified = metadata
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map(|duration| duration.as_millis() as i64)
            .unwrap_or(0);
        entries.push(ExternalEntry {
            path: relative_string(&root, &item.path()),
            name,
            is_dir: metadata.is_dir(),
            size: if metadata.is_dir() { 0 } else { metadata.len() },
            modified,
        });
    }
    entries.sort_by(|left, right| {
        left.is_dir.cmp(&right.is_dir).reverse().then_with(|| {
            left.name
                .to_lowercase()
                .cmp(&right.name.to_lowercase())
                .then_with(|| left.name.cmp(&right.name))
        })
    });
    entries.truncate(MAX_ENTRIES);
    Ok(entries)
}

pub(crate) fn rename_entry(device_id: &str, relative: &str, new_name: &str) -> Result<(), String> {
    if new_name.is_empty()
        || new_name == "."
        || new_name == ".."
        || new_name.contains(['/', '\\', ':'])
    {
        return Err("Invalid name".into());
    }
    let (_, from) = resolve(device_id, relative)?;
    let parent = from.parent().ok_or_else(|| "Invalid source path".to_string())?;
    let to = parent.join(new_name);
    if to.exists() {
        return Err("A file with that name already exists".into());
    }
    fs::rename(&from, &to).map_err(|error| format!("Cannot rename: {error}"))
}

/// Puts paths on the clipboard. A cut also sets Explorer's Preferred DropEffect.
///
/// `resolve` returns canonical paths, which are verbatim (`\\?\`) on Windows. The
/// shell clipboard formats do not resolve those, so paths are converted back to
/// drive-letter form first — otherwise Explorer lists the item but refuses to
/// paste it, and refuses to move it at all for a cut.
pub(crate) fn set_clipboard(paths: &[PathBuf], cut: bool) -> Result<(), String> {
    if paths.is_empty() {
        return Ok(());
    }
    let _clipboard = clipboard_win::Clipboard::new_attempts(10)
        .map_err(|error| format!("Failed to open the clipboard: {error}"))?;
    let strings: Vec<String> = paths
        .iter()
        .map(|path| shell_path(path).to_string_lossy().into_owned())
        .collect();
    clipboard_win::raw::set_file_list_with(&strings, clipboard_win::options::DoClear)
        .map_err(|error| format!("Failed to copy the files: {error}"))?;
    if cut {
        const DROPEFFECT_MOVE: u32 = 2;
        let format = clipboard_win::raw::register_format("Preferred DropEffect")
            .ok_or_else(|| "Failed to register the clipboard format".to_string())?;
        clipboard_win::raw::set_without_clear(format.get(), &DROPEFFECT_MOVE.to_le_bytes())
            .map_err(|error| format!("Failed to mark the files for moving: {error}"))?;
    }
    Ok(())
}

pub(crate) fn copy_entries(device_id: &str, relatives: &[String], cut: bool) -> Result<(), String> {
    let (_, paths) = resolve_many(device_id, relatives)?;
    set_clipboard(&paths, cut)
}

/// Deletes entries. `permanent` skips the Recycle Bin, which is what Shift+Delete
/// means.
///
/// A plain delete goes through the shell so the item lands in the Recycle Bin
/// when the volume has one. Removable media frequently has none, and the shell
/// call also fails when the caller's apartment is not the one it expects, so a
/// failed shell delete falls back to removing the paths directly: Delete must
/// always do something rather than silently leave the file in place.
pub(crate) fn delete_entries(
    device_id: &str,
    relatives: &[String],
    hwnd: HWND,
    permanent: bool,
) -> Result<(), String> {
    let (_, paths) = resolve_many(device_id, relatives)?;
    delete_paths(&paths, hwnd, permanent)
}

fn delete_paths(paths: &[PathBuf], hwnd: HWND, permanent: bool) -> Result<(), String> {
    if permanent {
        return paths.iter().try_for_each(|path| {
            remove_direct(path).map_err(|error| format!("Cannot delete {}: {error}", path.display()))
        });
    }
    let shell = shell_delete(paths, hwnd);
    if shell.is_ok() {
        return Ok(());
    }
    paths.iter().try_for_each(|path| {
        remove_direct(path).map_err(|error| {
            format!(
                "Cannot delete {}: {error} (the shell said: {})",
                path.display(),
                shell.as_ref().err().map(String::as_str).unwrap_or("-")
            )
        })
    })
}

/// Moves `paths` to the Recycle Bin with the shell's own delete.
fn shell_delete(paths: &[PathBuf], hwnd: HWND) -> Result<(), String> {
    // SHFileOperationW is a shell API too, so it needs the non-verbatim form.
    let joined = paths
        .iter()
        .map(|path| shell_path(path).to_string_lossy().into_owned())
        .collect::<Vec<_>>()
        .join("\0");
    let mut from: Vec<u16> = joined.encode_utf16().chain(once(0)).chain(once(0)).collect();
    let flags = FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_ALLOWUNDO;
    // SAFETY: `from` is double-NUL terminated as SHFileOperationW requires, and
    // the operation struct only borrows it for the duration of the call.
    let mut operation = SHFILEOPSTRUCTW {
        hwnd,
        wFunc: FO_DELETE,
        pFrom: PCWSTR(from.as_mut_ptr()),
        pTo: PCWSTR::null(),
        fFlags: flags.0 as u16,
        ..Default::default()
    };
    // SAFETY: all fields are valid and the call is synchronous.
    let result = unsafe { SHFileOperationW(&mut operation) };
    if result == 0 && !operation.fAnyOperationsAborted.as_bool() {
        Ok(())
    } else if result == 0 {
        Err("the shell aborted the delete".to_string())
    } else {
        Err(format!("the shell reported {result}"))
    }
}

/// Deletes one file or folder without the shell, clearing the read-only bit first
/// so a write-protected file on a card still goes away.
#[allow(clippy::permissions_set_readonly_false)] // Windows-only; the lint is about Unix modes.
fn remove_direct(path: &Path) -> std::io::Result<()> {
    let metadata = fs::symlink_metadata(path)?;
    if metadata.permissions().readonly() {
        let mut permissions = metadata.permissions();
        permissions.set_readonly(false);
        fs::set_permissions(path, permissions)?;
    }
    if metadata.is_dir() {
        fs::remove_dir_all(path)
    } else {
        fs::remove_file(path)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Entry paths are handed back to `resolve`, which joins them to the volume
    /// root; anything relative to the listed folder would break nested folders.
    #[test]
    fn entry_paths_are_relative_to_the_volume_root() {
        assert_eq!(
            relative_string(Path::new(r"E:"), Path::new(r"E:\app\sub")),
            "app/sub"
        );
        assert_eq!(relative_string(Path::new(r"E:"), Path::new(r"E:\app")), "app");
    }

    #[test]
    fn relative_paths_stay_inside_the_volume() {
        assert_eq!(normalize_relative("a/b\\c.txt").unwrap(), PathBuf::from("a/b/c.txt"));
        assert_eq!(normalize_relative("./a/./b").unwrap(), PathBuf::from("a/b"));
        assert!(normalize_relative("../secret").is_err());
        assert!(normalize_relative("a/../../secret").is_err());
        assert!(normalize_relative("C:/secret").is_err());
        assert!(normalize_relative("a:b").is_err());
    }

    /// `resolve` hands the clipboard canonical paths; the shell only understands
    /// drive-letter form, which is what made folders and cut fail to paste.
    #[test]
    fn clipboard_paths_drop_the_verbatim_prefix() {
        use std::ffi::OsString;
        assert_eq!(
            shell_path(Path::new(r"\\?\C:\Users\me\clip.mp4")),
            OsString::from(r"C:\Users\me\clip.mp4")
        );
        assert_eq!(
            shell_path(Path::new(r"\\?\UNC\server\share\a.txt")),
            OsString::from(r"\\server\share\a.txt")
        );
        assert_eq!(
            shell_path(Path::new(r"C:\plain\a.txt")),
            OsString::from(r"C:\plain\a.txt")
        );
    }

    /// Delete has to remove the item in both modes, including a read-only file
    /// on a card that has no Recycle Bin to fall back on.
    #[test]
    fn both_delete_modes_remove_a_temp_folder() {
        let base = std::env::temp_dir().join(format!("fly-island-delete-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(base.join("nested")).unwrap();
        fs::write(base.join("nested/read-only.txt"), b"x").unwrap();
        let mut permissions = fs::metadata(base.join("nested/read-only.txt")).unwrap().permissions();
        permissions.set_readonly(true);
        fs::set_permissions(base.join("nested/read-only.txt"), permissions).unwrap();

        delete_paths(std::slice::from_ref(&base), HWND::default(), true).unwrap();
        assert!(!base.exists(), "a permanent delete left the folder behind");

        fs::create_dir_all(&base).unwrap();
        fs::write(base.join("a.txt"), b"x").unwrap();
        // Whatever the shell does, the file is gone afterwards.
        let _ = delete_paths(&[base.join("a.txt")], HWND::default(), false);
        assert!(!base.join("a.txt").exists(), "a plain delete left the file behind");
        let _ = fs::remove_dir_all(&base);
    }
}
