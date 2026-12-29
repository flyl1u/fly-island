//! Directory listing and file operations, confined to a discovered external volume.
//!
//! Every command resolves its paths again at call time: a drive letter can be
//! reused after a replug, so a cached root is never trusted.
//!
//! Selection tokens bind a relative name to a mount and file identity.
//! Reparse points, unverified targets and volume roots cannot be modified.

use super::devices::{self, ExternalDevice};
use crate::win32::{disk_transfer::Pinned, drop_files, file_op::{file_stamp, FileStamp}, ole::shell_path};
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
    pub identity: Option<String>,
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
            value if valid_name(value) => path.push(value),
            _ => return Err("Invalid file name".into()),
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

const STALE: &str = "The selected file or device changed. Refresh and select it again.";

pub(crate) fn selected(
    device_id: &str, relative: &str, identity: &str, change: bool,
) -> Result<(PathBuf, FileStamp, Pinned), String> {
    let path = locate(device_id, relative)?.target();
    let stamp = file_stamp(&path).map_err(|e| e.to_string())?;
    if stamp.token(device_id, relative)? != identity {
        return Err(STALE.into());
    }
    let file = Pinned::open(&path, stamp, change).map_err(|e| e.to_string())?;
    device_by_id(device_id)?;
    file.verify(&path).map_err(|e| e.to_string())?;
    Ok((path, stamp, file))
}

pub(crate) fn selected_many(
    device_id: &str, relatives: &[String], identities: &[String],
) -> Result<Vec<(PathBuf, FileStamp, Pinned)>, String> {
    if relatives.is_empty() || relatives.len() != identities.len() || relatives.len() > 2000 {
        return Err(STALE.into());
    }
    let root = canonical_root(&device_by_id(device_id)?)?;
    let items = relatives.iter().zip(identities).map(|(relative, identity)| {
        let path = locate_within(&root, relative)?.target();
        let stamp = file_stamp(&path).map_err(|e| e.to_string())?;
        if stamp.token(device_id, relative)? != *identity { return Err(STALE.to_owned()); }
        let file = Pinned::open(&path, stamp, false).map_err(|e| e.to_string())?;
        Ok((path, stamp, file))
    }).collect::<Result<Vec<_>, String>>()?;
    device_by_id(device_id)?;
    for (path, _, file) in &items { file.verify(path).map_err(|e| e.to_string())?; }
    Ok(items)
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
        let path = relative_string(&root, &item.path());
        let stamp = file_stamp(&item.path()).ok();
        let identity = stamp.and_then(|value| value.token(device_id, &path).ok());
        entries.push(ExternalEntry {
            path,
            identity,
            name,
            is_dir: stamp.map_or_else(|| metadata.is_dir(), |value| value.is_dir),
            size: stamp.map_or_else(|| if metadata.is_dir() { 0 } else { metadata.len() },
                |value| if value.is_dir { 0 } else { value.size }),
            modified: stamp.map_or(modified, |value| value.modified_ms()),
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
    device_by_id(device_id)?;
    Ok(ExternalListing { entries, truncated })
}

pub(crate) fn rename_entry(
    device_id: &str, relative: &str, identity: &str, new_name: &str,
) -> Result<(), String> {
    if !valid_name(new_name) { return Err("Invalid name".into()); }
    let (path, _, item) = selected(device_id, relative, identity, true)?;
    let parent = path.parent().ok_or(STALE)?;
    let directory = file_stamp(parent).and_then(|stamp| Pinned::open(parent, stamp, false))
        .map_err(|e| e.to_string())?;
    item.verify(&path).map_err(|e| e.to_string())?;
    item.rename(&directory, new_name.as_ref())
        .map_err(|e| format!("Cannot rename: {e}"))?;
    item.verify(&parent.join(new_name))
        .map_err(|e| format!("Check both {} and {}: {e}", path.display(), parent.join(new_name).display()))
}

/// Puts paths on the clipboard. A cut also sets Explorer's Preferred DropEffect.
///
/// `resolve` returns canonical paths, which are verbatim (`\\?\`) on Windows. The
/// shell clipboard formats do not resolve those, so paths are converted back to
/// drive-letter form first — otherwise Explorer lists the item but refuses to
/// paste it, and refuses to move it at all for a cut.
fn set_clipboard(paths: &[PathBuf], cut: bool) -> Result<u32, String> {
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
    Ok(drop_files::sequence_number())
}

pub(crate) fn copy_entries(
    device_id: &str, relatives: &[String], identities: &[String], cut: bool,
) -> Result<(), String> {
    let items = selected_many(device_id, relatives, identities)?;
    if cut && items.iter().any(|(_, stamp, _)| stamp.is_dir) {
        return Err("DISK_CUT_IN_EXPLORER".into());
    }
    let paths = items.iter().map(|(path, _, _)| path.clone()).collect::<Vec<_>>();
    let stamps = items.iter().map(|(_, stamp, _)| *stamp).collect::<Vec<_>>();
    super::paste::record_selection(device_id, &paths, stamps, cut, || set_clipboard(&paths, cut))
}

fn permitted_delete(count: usize, permanent: bool) -> Result<(), String> {
    if !permanent {
        return Err("Recycling cannot be guaranteed here. Use Explorer to review the operation.".into());
    }
    if count != 1 { return Err("DISK_DELETE_IN_EXPLORER".into()); }
    Ok(())
}

pub(crate) fn delete_entries(
    device_id: &str, relatives: &[String], identities: &[String], permanent: bool,
) -> Result<(), String> {
    permitted_delete(relatives.len(), permanent)?;
    if identities.len() != 1 { return Err(STALE.into()); }
    let (path, stamp, file) = selected(device_id, &relatives[0], &identities[0], true)?;
    if stamp.is_dir { return Err("DISK_DELETE_IN_EXPLORER".into()); }
    file.delete_file(stamp).map_err(|error| format!("Cannot delete {}: {error}", path.display()))?;
    match fs::symlink_metadata(&path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        _ => Err(format!("Deletion not confirmed. Check {} before continuing.", path.display())),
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

    #[test]
    fn unverified_recycling_and_batch_purge_cannot_fall_back_to_path_deletion() {
        assert!(permitted_delete(1, false).is_err());
        assert!(permitted_delete(2, true).is_err());
        assert!(permitted_delete(0, true).is_err());
        assert!(permitted_delete(1, true).is_ok());
    }
}
