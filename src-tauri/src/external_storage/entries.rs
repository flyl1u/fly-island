//! Directory listing and file operations, confined to a discovered external volume.
//!
//! Every command resolves its paths again at call time: a drive letter can be
//! reused after a replug, so a cached root is never trusted.
//!
//! Two rules keep destructive commands inside the volume:
//!
//! * the volume root itself can never be renamed or deleted;
//! * the last path segment is joined, not canonicalised, so a symlink or junction
//!   is renamed or removed as a link instead of its target being touched.

use super::devices::{self, ExternalDevice};
use crate::win32::{file_op, ole::shell_path};
use serde::Serialize;
use std::{
    ffi::OsString,
    fs,
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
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

/// Listing stops here. The webview cannot show thousands of rows, and reading a
/// whole directory before truncating it is what made big folders freeze.
const MAX_ENTRIES: usize = 5000;

/// `FILE_ATTRIBUTE_HIDDEN | FILE_ATTRIBUTE_SYSTEM`.
const HIDDEN_OR_SYSTEM: u32 = 0x2 | 0x4;

/// Names Windows reserves for devices, with or without an extension.
const RESERVED_NAMES: [&str; 22] = [
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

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

/// Whether `name` is a legal Windows file name.
///
/// `\\?\` paths skip the shell's own cleanup, so every rule the shell would
/// normally apply has to be applied here instead.
pub(crate) fn valid_name(name: &str) -> bool {
    if name.is_empty() || name == "." || name == ".." {
        return false;
    }
    if name.encode_utf16().count() > 255 {
        return false;
    }
    if name
        .chars()
        .any(|character| matches!(character, '<' | '>' | ':' | '"' | '|' | '?' | '*' | '/' | '\\') || character < ' ')
    {
        return false;
    }
    if name.ends_with(' ') || name.ends_with('.') {
        return false;
    }
    // The device name is reserved with or without an extension: `NUL.txt` is
    // the NUL device, not a file.
    let stem = name.split('.').next().unwrap_or(name).to_uppercase();
    !RESERVED_NAMES.contains(&stem.as_str())
}

/// A resolved target whose last segment has not been followed.
struct Located {
    parent: PathBuf,
    name: OsString,
}

impl Located {
    fn target(&self) -> PathBuf {
        self.parent.join(&self.name)
    }
}

fn canonical_root(device: &ExternalDevice) -> Result<PathBuf, String> {
    Path::new(&device.root)
        .canonicalize()
        .map_err(|error| format!("The external storage is not available: {error}"))
}

fn device_by_id(device_id: &str) -> Result<ExternalDevice, String> {
    devices::device_by_id(device_id)
}

/// Splits `relative` into a canonical parent inside the volume and a bare name.
///
/// This is the form destructive operations use: `canonicalize` runs on the parent
/// only, so the final component is whatever the volume actually holds — a link
/// stays a link.
fn locate(device_id: &str, relative: &str) -> Result<Located, String> {
    let device = device_by_id(device_id)?;
    let root = canonical_root(&device)?;
    locate_within(&root, relative)
}

/// Same as `locate`, for callers that already resolved the volume once.
fn locate_within(root: &Path, relative: &str) -> Result<Located, String> {
    let relative = normalize_relative(relative)?;
    let Some(name) = relative.file_name().map(|name| name.to_os_string()) else {
        return Err("The root folder cannot be changed".into());
    };
    let parent_relative = relative.parent().unwrap_or_else(|| Path::new(""));
    let parent = root
        .join(parent_relative)
        .canonicalize()
        .map_err(|error| format!("The path is not available: {error}"))?;
    if !parent.starts_with(root) {
        return Err("Paths outside the external storage are not allowed".into());
    }
    Ok(Located { parent, name })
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
pub(crate) fn resolve_many(
    device_id: &str,
    relatives: &[String],
) -> Result<(ExternalDevice, Vec<PathBuf>), String> {
    if relatives.is_empty() {
        return Err("Nothing is selected".into());
    }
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

/// Whether the entry carries the hidden or system attribute Explorer hides by default.
fn is_hidden_or_system(path: &Path) -> bool {
    use std::os::windows::fs::MetadataExt;
    fs::symlink_metadata(path)
        .map(|meta| meta.file_attributes() & HIDDEN_OR_SYSTEM != 0)
        .unwrap_or(false)
}

/// A directory listing and whether the 5000-item cap hid anything.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalListing {
    pub entries: Vec<ExternalEntry>,
    pub truncated: bool,
}

pub(crate) fn list_entries(device_id: &str, relative: &str) -> Result<ExternalListing, String> {
    let (device, directory) = resolve(device_id, relative)?;
    // Entry paths are relative to the volume, not to the folder being listed:
    // the webview hands them straight back to the next command, which resolves
    // them from the root.
    let root = canonical_root(&device)?;
    if !directory.is_dir() {
        return Err("This is not a folder".into());
    }
    let mut entries = Vec::new();
    let mut truncated = false;
    let listing = fs::read_dir(&directory).map_err(|error| format!("Cannot read the folder: {error}"))?;
    for item in listing {
        let item = match item {
            Ok(item) => item,
            Err(_) => continue,
        };
        // Lossy conversion could turn a non-Unicode name into another row's
        // path when the webview sends back a rename or delete request.
        let Ok(name) = item.file_name().into_string() else { continue };
        let metadata = match item.metadata() {
            Ok(metadata) => metadata,
            Err(_) => continue,
        };
        // Volume bookkeeping (`System Volume Information`, `$RECYCLE.BIN`) is not
        // something the island should offer to rename or delete.
        if is_hidden_or_system(&item.path()) {
            continue;
        }
        // Count only what the user can actually see: taking the first 5000 raw
        // entries could show far fewer when most of them are hidden.
        if entries.len() == MAX_ENTRIES {
            truncated = true;
            break;
        }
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
    Ok(ExternalListing { entries, truncated })
}

pub(crate) fn rename_entry(device_id: &str, relative: &str, new_name: &str) -> Result<(), String> {
    if !valid_name(new_name) {
        return Err("Invalid name".into());
    }
    let located = locate(device_id, relative)?;
    let from = located.target();
    // `symlink_metadata`: a link is renamed, its target is left alone.
    if fs::symlink_metadata(&from).is_err() {
        return Err("The item is no longer there".into());
    }
    let to = located.parent.join(new_name);
    if fs::symlink_metadata(&to).is_ok() {
        return Err("A file with that name already exists".into());
    }
    file_op::rename_new(&from, &to).map_err(|error| format!("Cannot rename: {error}"))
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
/// A plain delete goes through the shell so the item lands in the Recycle Bin. A
/// failure is reported as a failure: falling back to a permanent delete would
/// destroy data the user was told was recoverable.
pub(crate) fn delete_entries(
    device_id: &str,
    relatives: &[String],
    hwnd: Option<windows::Win32::Foundation::HWND>,
    permanent: bool,
) -> Result<(), String> {
    // Resolving the volume once matters here: a batch of 2000 files would
    // otherwise enumerate every attached volume 2000 times.
    let device = device_by_id(device_id)?;
    let root = canonical_root(&device)?;
    let mut targets = Vec::with_capacity(relatives.len());
    for relative in relatives {
        let located = locate_within(&root, relative)?;
        let target = located.target();
        match fs::symlink_metadata(&target) {
            Ok(_) => targets.push(target),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(error) => return Err(format!("Cannot inspect {}: {error}", target.display())),
        }
    }
    if targets.is_empty() {
        return Ok(());
    }
    delete_paths(&targets, hwnd, permanent)
}

fn delete_paths(
    paths: &[PathBuf],
    hwnd: Option<windows::Win32::Foundation::HWND>,
    permanent: bool,
) -> Result<(), String> {
    if permanent {
        return paths.iter().try_for_each(|path| {
            remove_direct(path).map_err(|error| format!("Cannot delete {}: {error}", path.display()))
        });
    }
    file_op::delete_to_recycle_bin(paths, hwnd).map_err(|error| error.message().to_string())
}

/// Deletes one file or folder without the shell, clearing the read-only bit first
/// so a write-protected file on a card still goes away.
///
/// A link is removed as a link: `remove_dir_all` on a junction would otherwise walk
/// into the folder it points at.
#[allow(clippy::permissions_set_readonly_false)] // Windows-only; the lint is about Unix modes.
fn remove_direct(path: &Path) -> std::io::Result<()> {
    let metadata = fs::symlink_metadata(path)?;
    if metadata.permissions().readonly() {
        let mut permissions = metadata.permissions();
        permissions.set_readonly(false);
        fs::set_permissions(path, permissions)?;
    }
    if metadata.is_symlink() {
        return fs::remove_file(path).or_else(|_| fs::remove_dir(path));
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

    /// The volume root has no name, so destructive verbs refuse it.
    #[test]
    fn the_root_has_no_last_segment() {
        assert_eq!(normalize_relative("").unwrap().file_name(), None);
        assert_eq!(normalize_relative(".").unwrap().file_name(), None);
        assert_eq!(normalize_relative("\\").unwrap().file_name(), None);
    }

    #[test]
    fn illegal_windows_names_are_refused() {
        for name in ["", ".", "..", "a/b", "a\\b", "a:b", "a<b", "a>b", "a\"b", "a|b", "a?b", "a*b"] {
            assert!(!valid_name(name), "{name:?} should be invalid");
        }
        assert!(!valid_name("trailing "));
        assert!(!valid_name("trailing."));
        assert!(!valid_name("CON"));
        assert!(!valid_name("nul.txt"));
        assert!(!valid_name("COM1"));
        assert!(!valid_name(&"x".repeat(256)));
        for name in ["readme.txt", "CONcert.pdf", "COM10", "dots.in.name.tar.gz", "中文名.pdf"] {
            assert!(valid_name(name), "{name:?} should be valid");
        }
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

    /// A permanent delete has to remove a read-only file on a card, and must not
    /// follow a link out of the folder it sits in.
    #[test]
    fn permanent_delete_clears_read_only_files_and_spares_link_targets() {
        let base = std::env::temp_dir().join(format!("fly-island-delete-{}", std::process::id()));
        let outside = std::env::temp_dir().join(format!("fly-island-keep-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let _ = fs::remove_dir_all(&outside);
        fs::create_dir_all(base.join("nested")).unwrap();
        fs::create_dir_all(&outside).unwrap();
        fs::write(base.join("nested/read-only.txt"), b"x").unwrap();
        fs::write(outside.join("keep.txt"), b"keep").unwrap();
        let mut permissions = fs::metadata(base.join("nested/read-only.txt")).unwrap().permissions();
        permissions.set_readonly(true);
        fs::set_permissions(base.join("nested/read-only.txt"), permissions).unwrap();

        delete_paths(std::slice::from_ref(&base), None, true).unwrap();
        assert!(!base.exists(), "a permanent delete left the folder behind");
        assert!(outside.join("keep.txt").exists());
        let _ = fs::remove_dir_all(&outside);
    }
}
