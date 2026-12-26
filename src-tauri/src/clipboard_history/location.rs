//! Where the clipboard history lives: the app data folder, or a folder the user picked in
//! Settings → Clipboard. A small pointer file in the app data folder names the picked one,
//! since the history file itself moves with it.
//!
//! Moving copies first and switches last: the history and its images are copied and the
//! pointer written before anything old is removed, so a failure at any step leaves the
//! history where it was, whole.

use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs::{self, File, OpenOptions},
    io::{self, Read, Write},
    os::windows::fs::{MetadataExt, OpenOptionsExt},
    path::{Component, Path, PathBuf},
};
use windows::Win32::Storage::FileSystem::{
    DELETE, FILE_ATTRIBUTE_REPARSE_POINT, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
    FILE_GENERIC_READ, FILE_GENERIC_WRITE, FILE_SHARE_READ, FILE_SHARE_WRITE,
};

use super::image_access::managed_path;
use super::store::{PersistedClipboardHistory, HISTORY_FILE_NAME, IMAGE_DIRECTORY_NAME, MAX_IMAGE_PNG_BYTES};
use super::{ClipboardHistoryService, ClipboardHistoryState};
use crate::win32::file_op::{delete_open_file, has_single_link};

/// In the app data folder; listed in docs/architecture/contracts.md.
pub(super) const POINTER_FILE_NAME: &str = "clipboard-location.json";

// ClipboardStorageRows translates these recovery instructions in the active UI language.
const HISTORY_EXISTS: &str = "clipboard-history-exists";
const IMAGES_UNAVAILABLE: &str = "clipboard-images-unavailable";
const INVALID_PATH: &str = "clipboard-path-invalid";
const UNSAFE_FILE: &str = "clipboard-storage-unsafe";

fn storage_error(error: io::Error) -> String {
    use io::ErrorKind;
    match error.raw_os_error() {
        Some(32 | 33) => "clipboard-storage-in-use", // sharing or lock violation
        Some(39 | 112) => "clipboard-storage-full",
        Some(15 | 53 | 67 | 123 | 161 | 206 | 267) => INVALID_PATH,
        _ => match error.kind() {
            ErrorKind::PermissionDenied => "clipboard-storage-permission",
            ErrorKind::NotFound | ErrorKind::NotADirectory | ErrorKind::InvalidInput => INVALID_PATH,
            ErrorKind::InvalidData => UNSAFE_FILE,
            _ => return error.to_string(),
        },
    }.to_string()
}

#[derive(Serialize, Deserialize)]
struct Pointer {
    directory: String,
}

pub(super) struct StorageLocation {
    pub(super) history_path: PathBuf,
    pub(super) image_dir: PathBuf,
}

impl StorageLocation {
    pub(super) fn in_dir(directory: &Path) -> Self {
        Self { history_path: directory.join(HISTORY_FILE_NAME), image_dir: directory.join(IMAGE_DIRECTORY_NAME) }
    }

    fn directory(&self) -> PathBuf {
        self.history_path.parent().map(Path::to_path_buf).unwrap_or_default()
    }
}

/// Matches ClipboardStorageInfo in src/features/clipboard/api.ts.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardStorageInfo {
    directory: String,
    default_directory: String,
    is_default: bool,
}

/// The folder the pointer names, if it is still a usable absolute folder; otherwise the
/// history stays in (or falls back to) the app data folder.
pub(super) fn custom_directory(app_dir: &Path) -> Option<PathBuf> {
    let content = fs::read_to_string(app_dir.join(POINTER_FILE_NAME)).ok()?;
    let pointer: Pointer = serde_json::from_str(&content).ok()?;
    let directory = PathBuf::from(pointer.directory.trim());
    (directory.is_absolute() && fs::create_dir_all(directory.join(IMAGE_DIRECTORY_NAME)).is_ok()).then_some(directory)
}

fn write_pointer(app_dir: &Path, directory: Option<&Path>) -> Result<(), String> {
    let path = app_dir.join(POINTER_FILE_NAME);
    match directory {
        // Unlike old images the pointer must be removed. Report contention at open
        // time instead of retrying without DELETE and later reporting access denied.
        None => match OpenOptions::new()
            .access_mode(FILE_GENERIC_READ.0 | DELETE.0)
            .share_mode(FILE_SHARE_READ.0)
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT.0)
            .open(&path)
        {
            Ok(file) => verify_file(&file).and_then(|()| delete_open_file(&file)).map_err(storage_error),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(storage_error(error)),
        },
        Some(directory) => {
            let content = serde_json::to_string(&Pointer { directory: directory.to_string_lossy().to_string() })
                .map_err(|error| error.to_string())?;
            // Do not truncate a link before checking what we actually opened.
            let update = || -> io::Result<()> {
                let mut file = OpenOptions::new().write(true).create(true).truncate(false)
                    .share_mode(FILE_SHARE_READ.0).custom_flags(FILE_FLAG_OPEN_REPARSE_POINT.0).open(&path)?;
                verify_file(&file)?;
                file.write_all(content.as_bytes())?;
                file.set_len(content.len() as u64)
            };
            update().map_err(storage_error)
        }
    }
}

fn same_directory(left: &Path, right: &Path) -> bool {
    match (fs::canonicalize(left), fs::canonicalize(right)) {
        (Ok(left), Ok(right)) => left == right,
        _ => left == right,
    }
}

fn ensure_history_absent(history_path: &Path) -> Result<(), String> {
    match fs::symlink_metadata(history_path) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(storage_error(error)),
        Ok(_) => Err(HISTORY_EXISTS.to_string()),
    }
}

/// A target file can appear while images are copying. Only roll back files we created.
fn write_new_file(path: &Path, mut source: impl Read) -> io::Result<File> {
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .access_mode(FILE_GENERIC_WRITE.0 | DELETE.0)
        .share_mode(FILE_SHARE_READ.0)
        .open(path)?;
    io::copy(&mut source, &mut file).inspect_err(|_| {
        let _ = delete_open_file(&file);
    })?;
    Ok(file)
}

fn verify_regular(file: &File) -> io::Result<()> {
    let metadata = file.metadata()?;
    if !metadata.is_file() || metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT.0 != 0 {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(())
}

fn verify_file(file: &File) -> io::Result<()> {
    verify_regular(file)?;
    if !has_single_link(file) {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(())
}

fn open_source(path: &Path) -> io::Result<File> {
    let mut options = OpenOptions::new();
    options.read(true).share_mode(FILE_SHARE_READ.0).custom_flags(FILE_FLAG_OPEN_REPARSE_POINT.0);
    // Read-only sources can still be copied. Their old copy will stay in place.
    let file = options.access_mode(FILE_GENERIC_READ.0 | DELETE.0).open(path)
        .or_else(|_| options.access_mode(FILE_GENERIC_READ.0).open(path))?;
    // Removing one source name by handle leaves any other hard links intact.
    verify_regular(&file)?;
    Ok(file)
}

// The selected folder may itself be redirected. Only open the resolved destination
// and its managed subfolder, never the whole chain of user profile ancestors.
fn open_folder(directory: &Path) -> io::Result<File> {
    let file = OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ.0 | FILE_SHARE_WRITE.0)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0 | FILE_FLAG_OPEN_REPARSE_POINT.0)
        .open(directory)?;
    let metadata = file.metadata()?;
    if !metadata.is_dir() || metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT.0 != 0 {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(file)
}

fn identical_images(mut source: &File, mut target: &File) -> io::Result<bool> {
    let mut remaining = source.metadata()?.len();
    if remaining == 0 || remaining > MAX_IMAGE_PNG_BYTES as u64 {
        return Err(io::ErrorKind::InvalidData.into());
    }
    if target.metadata()?.len() != remaining {
        return Ok(false);
    }
    let (mut left, mut right) = ([0; 8192], [0; 8192]);
    while remaining > 0 {
        let size = remaining.min(left.len() as u64) as usize;
        source.read_exact(&mut left[..size])?;
        target.read_exact(&mut right[..size])?;
        if left[..size] != right[..size] {
            return Ok(false);
        }
        remaining -= size as u64;
    }
    Ok(true)
}

#[derive(Default)]
struct PendingCopies {
    created: Vec<File>,
    reused: Vec<File>,
}

impl PendingCopies {
    fn copy_image(&mut self, source: &File, destination: &Path) -> io::Result<()> {
        match write_new_file(destination, source) {
            Ok(file) => self.created.push(file),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {
                let file = OpenOptions::new().read(true).share_mode(FILE_SHARE_READ.0)
                    .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT.0).open(destination)?;
                verify_file(&file)?;
                if !identical_images(source, &file)? {
                    return Err(error);
                }
                self.reused.push(file);
            }
            Err(error) => return Err(error),
        }
        Ok(())
    }
}

impl Drop for PendingCopies {
    fn drop(&mut self) {
        for file in &self.created {
            let _ = delete_open_file(file);
        }
    }
}

impl ClipboardHistoryService {
    pub(super) fn history_path(&self) -> PathBuf {
        self.location.lock().map(|location| location.history_path.clone()).unwrap_or_default()
    }

    pub(super) fn image_dir(&self) -> PathBuf {
        self.location.lock().map(|location| location.image_dir.clone()).unwrap_or_default()
    }

    pub(super) fn storage_info(&self) -> Result<ClipboardStorageInfo, String> {
        let directory = self.location.lock().map_err(|error| error.to_string())?.directory();
        Ok(ClipboardStorageInfo {
            is_default: same_directory(&directory, &self.app_dir),
            directory: directory.to_string_lossy().to_string(),
            default_directory: self.app_dir.to_string_lossy().to_string(),
        })
    }

    /// Moves the history and its images to `target` (empty: back to the app data folder).
    pub(super) fn move_storage(&self, target: &str) -> Result<ClipboardStorageInfo, String> {
        let target = target.trim();
        let target = if target.is_empty() { self.app_dir.clone() } else { PathBuf::from(target) };
        // Paths containing .. cannot be read back by managed_path.
        if !target.is_absolute() || target.components().any(|part| part == Component::ParentDir) {
            return Err(INVALID_PATH.to_string());
        }
        // Lock order as everywhere else: the state, then the location.
        let mut state = self.state.lock().map_err(|error| error.to_string())?;
        let mut location = self.location.lock().map_err(|error| error.to_string())?;
        if same_directory(&target, &location.directory()) {
            drop((state, location));
            return self.storage_info();
        }
        migrate_history(&self.app_dir, &target, &mut location, &mut state)?;
        drop((state, location));
        self.storage_info()
    }
}

fn migrate_history(
    app_dir: &Path,
    target: &Path,
    location: &mut StorageLocation,
    state: &mut ClipboardHistoryState,
) -> Result<(), String> {
    let next = StorageLocation::in_dir(target);
    ensure_history_absent(&next.history_path)?;
    let create = |path: &Path| fs::create_dir_all(path).map_err(|error| {
        if error.kind() == io::ErrorKind::AlreadyExists { INVALID_PATH.to_string() } else { storage_error(error) }
    });
    create(target)?;
    let root = fs::canonicalize(target).map_err(storage_error)?;
    let _folder = open_folder(&root).map_err(storage_error)?;
    let physical = StorageLocation::in_dir(&root);
    create(&physical.image_dir)?;
    let _images = open_folder(&physical.image_dir).map_err(storage_error)?;
    if same_directory(&physical.image_dir, &location.image_dir) {
        return Err(UNSAFE_FILE.to_string());
    }
    let mut pending = PendingCopies::default();
    let mut sources = Vec::new();
    let mut seen = HashSet::new();
    let mut items = state.items.clone();
    let original_history = match open_source(&location.history_path) {
        // A second history file could still reference the source images.
        Ok(file) if !has_single_link(&file) => return Err(UNSAFE_FILE.to_string()),
        Ok(file) => Some(file),
        Err(error) if error.kind() == io::ErrorKind::NotFound => None,
        Err(error) => return Err(storage_error(error)),
    };
    for image in items.iter_mut().filter_map(|item| item.image.as_mut()) {
        for stored in [&mut image.original_path, &mut image.thumbnail_path] {
            // An image already gone stays as it is; the history row shows it as unavailable.
            let Ok(source) = managed_path(&location.image_dir, stored) else { continue };
            let Some(name) = source.file_name() else { continue };
            let destination = next.image_dir.join(name);
            if seen.insert(source.clone()) {
                if fs::symlink_metadata(&*stored).map_err(storage_error)?.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT.0 != 0 {
                    return Err(UNSAFE_FILE.to_string());
                }
                let file = open_source(&source).map_err(storage_error)?;
                pending.copy_image(&file, &physical.image_dir.join(name)).map_err(|error| {
                    if error.kind() == io::ErrorKind::AlreadyExists {
                        IMAGES_UNAVAILABLE.to_string()
                    } else {
                        storage_error(error)
                    }
                })?;
                sources.push(file);
            }
            *stored = destination.to_string_lossy().to_string();
        }
    }
    let history = PersistedClipboardHistory { settings: state.settings.clone(), items };
    let content = serde_json::to_string_pretty(&history).map_err(|error| error.to_string())?;
    pending.created.push(write_new_file(&physical.history_path, content.as_bytes()).map_err(|error| {
        if error.kind() == io::ErrorKind::AlreadyExists {
            HISTORY_EXISTS.to_string()
        } else {
            storage_error(error)
        }
    })?);
    // Keep the user's path in the pointer, but abort if a junction was retargeted.
    if fs::canonicalize(target).map_err(storage_error)? != root {
        return Err(INVALID_PATH.to_string());
    }
    let pointed = (!same_directory(target, app_dir)).then_some(target);
    write_pointer(app_dir, pointed)?;

    // Both new and reused files are pinned until the pointer and in-memory state agree.
    state.items = history.items;
    let previous = std::mem::replace(location, next);
    pending.created.clear();
    // If the old history cannot be removed, it still needs its images.
    if original_history.is_some_and(|file| delete_open_file(&file).is_err()) {
        return Ok(());
    }
    for file in sources {
        let _ = delete_open_file(&file);
    }
    let _ = fs::remove_dir(&previous.image_dir);
    Ok(())
}

#[cfg(test)]
#[path = "location_migration_tests.rs"]
mod migration_tests;

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn test_directory(name: &str) -> PathBuf {
        let suffix = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock must be after the epoch")
            .as_nanos();
        std::env::temp_dir().join(format!("fly-clipboard-location-{name}-{}-{suffix}", std::process::id()))
    }

    #[test]
    fn existing_history_file_is_refused_and_left_unchanged() {
        let directory = test_directory("existing");
        fs::create_dir_all(&directory).expect("test directory should be created");
        let path = directory.join(HISTORY_FILE_NAME);
        let original = b"{\"items\":[\"keep\"]}";
        fs::write(&path, original).expect("history file should be written");

        let error = ensure_history_absent(&path).expect_err("existing history must be refused");
        assert_eq!(error, "clipboard-history-exists");
        assert_eq!(fs::read(&path).expect("history file should be readable"), original);

        fs::remove_dir_all(directory).expect("test directory should be removed");
    }

    #[test]
    fn missing_history_file_is_allowed() {
        let directory = test_directory("missing");
        fs::create_dir_all(&directory).expect("test directory should be created");
        let path = directory.join(HISTORY_FILE_NAME);

        ensure_history_absent(&path).expect("missing history must be allowed");
        assert!(!path.exists());

        fs::remove_dir_all(directory).expect("test directory should be removed");
    }

    #[test]
    fn a_late_history_file_and_an_existing_image_are_never_replaced() {
        let directory = test_directory("collision");
        fs::create_dir_all(&directory).unwrap();
        ensure_history_absent(&directory.join(HISTORY_FILE_NAME)).unwrap();
        for name in [HISTORY_FILE_NAME, "image.png"] {
            let path = directory.join(name);
            write_new_file(&path, &b"keep"[..]).unwrap();
            let error = write_new_file(&path, &b"new"[..]).unwrap_err();
            assert_eq!(error.kind(), io::ErrorKind::AlreadyExists);
            assert_eq!(fs::read(path).unwrap(), b"keep");
        }
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn failed_copy_removes_only_its_own_partial_file() {
        struct Broken;
        impl Read for Broken {
            fn read(&mut self, _: &mut [u8]) -> io::Result<usize> {
                Err(io::Error::other("read failed"))
            }
        }
        let directory = test_directory("partial");
        fs::create_dir_all(&directory).unwrap();
        let path = directory.join("image.png");
        assert!(write_new_file(&path, (&b"partial"[..]).chain(Broken)).is_err());
        assert!(!path.exists());
        fs::remove_dir_all(directory).unwrap();
    }
}
