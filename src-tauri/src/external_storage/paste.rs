//! Pasting files from the Windows clipboard into the browsed external volume.
//!
//! Explorer's own Copy / Cut land in the same two clipboard formats this reads:
//! `CF_HDROP` for the file list and `Preferred DropEffect` for "move" versus
//! "copy". Nothing here trusts the clipboard's origin — every source is checked
//! again before it is copied, and the destination is always inside the volume.
//!
//! Pasting is two steps: [`plan_paste`] reports the name clashes, the island asks
//! the user, and [`paste_into`] applies the answers. A paste with no clashes goes
//! straight to the second step.

use super::entries::resolve;
use crate::win32::ole::shell_path;
use serde::Serialize;
use std::{
    collections::HashMap,
    ffi::{OsStr, OsString},
    fs, io,
    path::{Path, PathBuf},
};
use windows::{
    core::PCWSTR,
    Win32::{
        Foundation::HGLOBAL,
        System::{
            DataExchange::{
                CloseClipboard, EmptyClipboard, GetClipboardData, IsClipboardFormatAvailable,
                OpenClipboard, RegisterClipboardFormatW,
            },
            Memory::{GlobalLock, GlobalUnlock},
            Ole::CF_HDROP,
        },
        UI::Shell::{DragQueryFileW, HDROP},
    },
};

const DROPEFFECT_MOVE: u32 = 2;
/// A paste of more than this many top-level items is refused rather than freezing the host.
const MAX_ITEMS: usize = 2000;
/// Used when the UI sends no choice for a source, and for the "keep both" answer.
const ACTION_COPY: &str = "copy";
const ACTION_REPLACE: &str = "replace";
const ACTION_SKIP: &str = "skip";
/// Fallback for the "keep both" suffix when the UI sends an empty one.
const FALLBACK_SUFFIX: &str = "_copy";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PasteOutcome {
    pub copied: usize,
    pub moved: usize,
    pub skipped: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ClipboardState {
    pub count: usize,
    pub cut: bool,
}

/// One name clash the island has to ask about before pasting.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PasteConflict {
    /// Absolute source path, also the key the answer is sent back under.
    pub source: String,
    pub name: String,
    pub is_dir: bool,
    /// 0 for folders, which are not walked just to fill in a dialog.
    pub size: u64,
    pub target_size: u64,
    /// The name "save as a copy" would create, so the dialog can name it up front.
    pub copy_name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PastePlan {
    /// Sources that would be pasted if nothing clashed.
    pub items: usize,
    pub cut: bool,
    pub conflicts: Vec<PasteConflict>,
}

/// What the clipboard currently offers, for enabling the Paste button.
pub(crate) fn clipboard_state() -> ClipboardState {
    match with_clipboard(|| Ok((read_files()?, read_cut()))) {
        Ok((files, cut)) => ClipboardState { count: files.len(), cut },
        Err(_) => ClipboardState { count: 0, cut: false },
    }
}

/// Lists the clashes between the clipboard and `relative`, without touching the disk.
pub(crate) fn plan_paste(
    device_id: &str,
    relative: &str,
    copy_suffix: &str,
) -> Result<PastePlan, String> {
    let destination = destination_path(device_id, relative)?;
    let (items, cut) = collect(&destination)?;
    let mut conflicts = Vec::new();
    for item in &items {
        let target = destination.join(&item.name);
        if !target.exists() {
            continue;
        }
        conflicts.push(PasteConflict {
            source: item.path.to_string_lossy().into_owned(),
            name: item.name.to_string_lossy().into_owned(),
            is_dir: item.path.is_dir(),
            size: file_size(&item.path),
            target_size: file_size(&target),
            copy_name: unique_target(&destination, &item.name, copy_suffix)
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_default(),
        });
    }
    Ok(PastePlan { items: items.len(), cut, conflicts })
}

/// Copies or moves every file on the clipboard into `relative` on the device.
///
/// `choices` maps a source path to `replace`, `skip` or `copy`; anything else
/// keeps both files under a suffixed name.
pub(crate) fn paste_into(
    device_id: &str,
    relative: &str,
    choices: &HashMap<String, String>,
    copy_suffix: &str,
) -> Result<PasteOutcome, String> {
    let destination = destination_path(device_id, relative)?;
    let (items, cut) = collect(&destination)?;
    let mut outcome = PasteOutcome::default();
    for item in items {
        let action = choices
            .get(&item.path.to_string_lossy().into_owned())
            .map(String::as_str)
            .unwrap_or(ACTION_COPY);
        if action == ACTION_SKIP {
            outcome.skipped += 1;
            continue;
        }
        let plain = destination.join(&item.name);
        let replace = action == ACTION_REPLACE && plain.exists();
        let target = if replace { plain } else { unique_target(&destination, &item.name, copy_suffix) };
        // Overwriting means removing first: a copy would otherwise land inside
        // an existing folder, and a rename would fail outright.
        if replace && remove_path(&target).is_err() {
            outcome.skipped += 1;
            continue;
        }
        let result = if cut {
            move_path(&item.path, &target).map(|()| outcome.moved += 1)
        } else {
            copy_path(&item.path, &target).map(|()| outcome.copied += 1)
        };
        if result.is_err() {
            outcome.skipped += 1;
        }
    }

    if cut && outcome.moved > 0 && outcome.skipped == 0 {
        clear_clipboard();
    }
    Ok(outcome)
}

fn destination_path(device_id: &str, relative: &str) -> Result<PathBuf, String> {
    let (_, destination) = resolve(device_id, relative)?;
    // `resolve` returns a verbatim path; the shell formats and the comparison
    // below both work in drive-letter form.
    let destination = PathBuf::from(shell_path(&destination));
    if !destination.is_dir() {
        return Err("This is not a folder".into());
    }
    Ok(destination)
}

struct ClipboardItem {
    path: PathBuf,
    name: OsString,
}

/// The clipboard entries that could actually land in `destination`, plus whether it was a cut.
fn collect(destination: &Path) -> Result<(Vec<ClipboardItem>, bool), String> {
    let (sources, cut) = with_clipboard(|| Ok((read_files()?, read_cut())))?;
    if sources.is_empty() {
        return Err("The clipboard does not contain any files".into());
    }
    if sources.len() > MAX_ITEMS {
        return Err(format!("Too many items to paste at once ({})", sources.len()));
    }
    let mut items = Vec::with_capacity(sources.len());
    for source in sources {
        let path = PathBuf::from(shell_path(&source));
        // A folder cannot be pasted inside itself, and cutting into the folder a
        // file already lives in is a no-op rather than an error.
        if !path.exists() || destination.starts_with(&path) {
            continue;
        }
        if cut && path.parent() == Some(destination) {
            continue;
        }
        let Some(name) = path.file_name().map(OsStr::to_os_string) else { continue };
        items.push(ClipboardItem { path, name });
    }
    Ok((items, cut))
}

/// Opens the clipboard with a few retries, runs `read`, then always closes it again.
fn with_clipboard<T>(read: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    let mut last = String::new();
    let mut opened = false;
    for _ in 0..10 {
        // SAFETY: opening the clipboard with no owner window; a success is
        // balanced by exactly one CloseClipboard below.
        match unsafe { OpenClipboard(None) } {
            Ok(()) => {
                opened = true;
                break;
            }
            Err(error) => {
                last = error.to_string();
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
        }
    }
    if !opened {
        return Err(format!("Failed to open the clipboard: {last}"));
    }
    let result = read();
    // SAFETY: pairs the successful OpenClipboard above, on the same thread.
    let _ = unsafe { CloseClipboard() };
    result
}

fn read_files() -> Result<Vec<PathBuf>, String> {
    // SAFETY: a plain clipboard query; the clipboard is open on this thread.
    unsafe { IsClipboardFormatAvailable(CF_HDROP.0 as u32) }
        .map_err(|_| "The clipboard does not contain any files".to_string())?;
    // SAFETY: CF_HDROP is present, so the returned handle is a live HDROP owned
    // by the clipboard; it must not be freed here.
    let handle = unsafe { GetClipboardData(CF_HDROP.0 as u32) }
        .map_err(|error| format!("Cannot read the clipboard: {error}"))?;
    let drop = HDROP(handle.0);
    // SAFETY: u32::MAX asks DragQueryFileW for the item count instead of a name.
    let count = unsafe { DragQueryFileW(drop, u32::MAX, None) } as usize;
    let mut paths = Vec::new();
    for index in 0..count.min(MAX_ITEMS) {
        // SAFETY: with no buffer this same call returns the required length.
        let length = unsafe { DragQueryFileW(drop, index as u32, None) } as usize;
        if length == 0 {
            continue;
        }
        let mut buffer = vec![0u16; length + 1];
        // SAFETY: `buffer` has room for `length` units plus the trailing NUL.
        let written = unsafe { DragQueryFileW(drop, index as u32, Some(&mut buffer)) } as usize;
        buffer.truncate(written);
        paths.push(PathBuf::from(String::from_utf16_lossy(&buffer)));
    }
    Ok(paths)
}

/// Explorer stores a DWORD here: 2 means "move on paste", anything else copies.
fn read_cut() -> bool {
    let name: Vec<u16> = "Preferred DropEffect\0".encode_utf16().collect();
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
    // SAFETY: locking a live clipboard block returns a readable pointer.
    let pointer = unsafe { GlobalLock(memory) }.cast::<u32>();
    if pointer.is_null() {
        return false;
    }
    // SAFETY: the format is a four-byte DWORD; GlobalLock only guarantees byte
    // alignment, so the read must be unaligned.
    let value = unsafe { pointer.read_unaligned() };
    // SAFETY: pairs the successful GlobalLock above.
    let _ = unsafe { GlobalUnlock(memory) };
    value & DROPEFFECT_MOVE != 0
}

/// Best-effort clear, used after a cut so the same files are not pasted twice.
fn clear_clipboard() {
    // SAFETY: opening and emptying the clipboard; any failure leaves it as it was.
    unsafe {
        if OpenClipboard(None).is_ok() {
            let _ = EmptyClipboard();
            let _ = CloseClipboard();
        }
    }
}

/// `name`, then `stem{suffix}.ext`, `stem{suffix}2.ext`… — the "keep both" names.
fn unique_target(directory: &Path, name: &OsStr, suffix: &str) -> PathBuf {
    let first = directory.join(name);
    if !first.exists() {
        return first;
    }
    let original = Path::new(name);
    let stem = original
        .file_stem()
        .map(OsStr::to_os_string)
        .unwrap_or_else(|| name.to_os_string());
    let extension = original.extension().map(OsStr::to_os_string);
    let suffix = if suffix.is_empty() { FALLBACK_SUFFIX } else { suffix };
    for index in 1..1000 {
        let mut candidate = stem.clone();
        candidate.push(suffix);
        if index > 1 {
            candidate.push(index.to_string());
        }
        if let Some(extension) = &extension {
            candidate.push(".");
            candidate.push(extension);
        }
        let path = directory.join(candidate);
        if !path.exists() {
            return path;
        }
    }
    first
}

fn file_size(path: &Path) -> u64 {
    fs::symlink_metadata(path)
        .map(|meta| if meta.is_dir() { 0 } else { meta.len() })
        .unwrap_or(0)
}

fn copy_path(from: &Path, to: &Path) -> io::Result<()> {
    // `symlink_metadata` keeps a directory symlink from being walked as a tree,
    // which could otherwise loop forever on a crafted drive.
    let metadata = fs::symlink_metadata(from)?;
    if metadata.is_dir() {
        fs::create_dir_all(to)?;
        for entry in fs::read_dir(from)? {
            let entry = entry?;
            copy_path(&entry.path(), &to.join(entry.file_name()))?;
        }
        Ok(())
    } else {
        fs::copy(from, to).map(|_| ())
    }
}

fn move_path(from: &Path, to: &Path) -> io::Result<()> {
    match fs::rename(from, to) {
        Ok(()) => Ok(()),
        // Renaming across volumes fails; fall back to copy-then-delete.
        Err(_) => {
            copy_path(from, to)?;
            remove_path(from)
        }
    }
}

fn remove_path(path: &Path) -> io::Result<()> {
    if fs::symlink_metadata(path)?.is_dir() {
        fs::remove_dir_all(path)
    } else {
        fs::remove_file(path)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn duplicate_names_gain_the_copy_suffix() {
        let root = std::env::temp_dir().join("fly-island-paste-names");
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join("report.pdf"), b"x").unwrap();
        fs::write(root.join("report_副本.pdf"), b"x").unwrap();
        fs::create_dir_all(root.join("photos")).unwrap();

        let name = OsString::from("report.pdf");
        assert_eq!(unique_target(&root, &name, "_副本"), root.join("report_副本2.pdf"));
        let photos = OsString::from("photos");
        assert_eq!(unique_target(&root, &photos, "_副本"), root.join("photos_副本"));
        let fresh = OsString::from("fresh.txt");
        assert_eq!(unique_target(&root, &fresh, "_副本"), root.join("fresh.txt"));
        // An empty suffix still has to produce a different name.
        assert_eq!(unique_target(&root, &name, ""), root.join("report_copy.pdf"));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn folders_are_copied_recursively() {
        let root = std::env::temp_dir().join("fly-island-paste-copy");
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("from/nested")).unwrap();
        fs::write(root.join("from/nested/a.txt"), b"a").unwrap();
        fs::write(root.join("from/b.txt"), b"b").unwrap();

        copy_path(&root.join("from"), &root.join("to")).unwrap();
        assert_eq!(fs::read(root.join("to/nested/a.txt")).unwrap(), b"a");
        assert_eq!(fs::read(root.join("to/b.txt")).unwrap(), b"b");
        let _ = fs::remove_dir_all(&root);
    }
}
