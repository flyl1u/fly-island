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

use super::entries::{resolve, valid_name};
use crate::win32::{drop_files, file_op, ole::shell_path};
use serde::Serialize;
use std::{
    collections::HashMap,
    ffi::{OsStr, OsString},
    fs, io,
    path::{Path, PathBuf},
};

/// Windows reports a cross-volume rename with this error; other rename failures
/// (a held file, an access denial) must not be retried as copy-then-delete.
const ERROR_NOT_SAME_DEVICE: i32 = windows::Win32::Foundation::ERROR_NOT_SAME_DEVICE.0 as i32;

/// A paste of more than this many top-level items is refused rather than freezing the host.
const MAX_ITEMS: usize = 2000;
/// One folder copy stops after this many nested levels.
const MAX_DEPTH: usize = 32;
/// One paste stops after this many entries, links included.
const MAX_COPIED: usize = 50_000;
/// How many suffixed names "keep both" tries before giving up.
const MAX_SUFFIXES: usize = 1000;
/// Length limit for the suffix, which has to leave room for a name and an extension.
const MAX_SUFFIX_LEN: usize = 32;

/// Used when the UI sends no choice for a source.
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
    /// Copies that landed but whose source could not be deleted after a cut.
    pub partial: usize,
}

/// How a move ended. A copy that landed is never undone because deleting the
/// source failed — that would destroy the only surviving copy.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum MoveState {
    Complete,
    SourceLeft,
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
    match with_clipboard(|clipboard| Ok((clipboard.file_list()?, clipboard.drop_effect_is_move()))) {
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
    let suffix = checked_suffix(copy_suffix);
    let mut conflicts = Vec::new();
    for item in &items {
        let target = destination.join(&item.name);
        if fs::symlink_metadata(&target).is_err() {
            continue;
        }
        conflicts.push(PasteConflict {
            source: item.path.to_string_lossy().into_owned(),
            name: item.name.to_string_lossy().into_owned(),
            is_dir: item.path.is_dir(),
            size: file_size(&item.path),
            target_size: file_size(&target),
            copy_name: unique_target(&destination, &item.name, &suffix)
                .map(|path| {
                    path.file_name()
                        .map(|name| name.to_string_lossy().into_owned())
                        .unwrap_or_default()
                })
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
    let suffix = checked_suffix(copy_suffix);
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
        let replace = action == ACTION_REPLACE && fs::symlink_metadata(&plain).is_ok();
        if replace && same_item(&item.path, &plain) {
            // "Replace" with the very same file would delete the only copy.
            outcome.skipped += 1;
            continue;
        }
        let target = if replace {
            plain
        } else {
            match unique_target(&destination, &item.name, &suffix) {
                Ok(path) => path,
                Err(_) => {
                    outcome.skipped += 1;
                    continue;
                }
            }
        };
        let result = if replace {
            replace_with(&item.path, &target, cut).map(|state| {
                if cut {
                    outcome.moved += 1;
                    if state == MoveState::SourceLeft {
                        outcome.partial += 1;
                    }
                } else {
                    outcome.copied += 1;
                }
            })
        } else if cut {
            move_path(&item.path, &target).map(|state| {
                outcome.moved += 1;
                if state == MoveState::SourceLeft {
                    outcome.partial += 1;
                }
            })
        } else {
            copy_tree(&item.path, &target).map(|()| outcome.copied += 1)
        };
        if result.is_err() {
            // `replace_with` already restores its own backup. A fresh target
            // from a plain copy/move is ours to discard: leaving half a folder
            // behind would look like a successful paste on the next refresh.
            if !replace {
                let _ = remove_any(&target);
            }
            outcome.skipped += 1;
        }
    }

    // A partially moved source must stay on the clipboard so it can be moved again.
    if cut && outcome.moved > 0 && outcome.skipped == 0 && outcome.partial == 0 {
        let _ = with_clipboard(|clipboard| {
            clipboard.clear();
            Ok(())
        });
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

/// Opens the clipboard, runs `read`, then always closes it again.
fn with_clipboard<T>(read: impl FnOnce(&drop_files::Clipboard) -> Result<T, String>) -> Result<T, String> {
    drop_files::with_clipboard(read)
}

/// The clipboard entries that could actually land in `destination`, plus whether it was a cut.
fn collect(destination: &Path) -> Result<(Vec<ClipboardItem>, bool), String> {
    let (sources, cut) = with_clipboard(|clipboard| {
        Ok((clipboard.file_list()?, clipboard.drop_effect_is_move()))
    })?;
    if sources.is_empty() {
        return Err("The clipboard does not contain any files".into());
    }
    if sources.len() > MAX_ITEMS {
        // Refusing beats pasting a prefix of the list: a cut would then clear the
        // clipboard and silently drop the rest.
        return Err(format!(
            "Too many items to paste at once ({} of at most {MAX_ITEMS})",
            sources.len()
        ));
    }
    let Some(destination_key) = comparable(destination) else {
        return Err("The destination folder is not available".into());
    };
    let mut items = Vec::with_capacity(sources.len());
    for source in sources {
        let path = PathBuf::from(shell_path(&source));
        if fs::symlink_metadata(&path).is_err() {
            continue;
        }
        let Some(source_key) = comparable(&path) else { continue };
        // A folder cannot be pasted inside itself.
        if contains(&source_key, &destination_key) {
            continue;
        }
        let parent_matches = path
            .parent()
            .and_then(comparable)
            .map(|parent| parent == destination_key)
            .unwrap_or(false);
        // Cutting into the folder a file already lives in is a no-op, not an error.
        if cut && parent_matches {
            continue;
        }
        let Some(name) = path.file_name().map(OsStr::to_os_string) else { continue };
        items.push(ClipboardItem { path, name });
    }
    Ok((items, cut))
}

/// A path as the comparison below needs it: absolute, resolved, lowercased.
///
/// Windows compares names case-insensitively, so `E:\A.txt` and `e:\a.txt` are the
/// same file; a byte-for-byte comparison would let a self-copy through.
fn comparable(path: &Path) -> Option<String> {
    let resolved = fs::canonicalize(path).ok()?;
    Some(
        resolved
            .to_string_lossy()
            .trim_start_matches(r"\\?\")
            .replace('/', "\\")
            .to_lowercase(),
    )
}

/// Whether `child` is `parent` or sits inside it.
fn contains(parent: &str, child: &str) -> bool {
    if child == parent {
        return true;
    }
    child
        .strip_prefix(parent)
        .map(|rest| rest.starts_with('\\'))
        .unwrap_or(false)
}

/// Whether two paths name the same item.
fn same_item(left: &Path, right: &Path) -> bool {
    match (comparable(left), comparable(right)) {
        (Some(left), Some(right)) => left == right,
        _ => false,
    }
}

/// A suffix that is safe to append to a file name.
fn checked_suffix(suffix: &str) -> String {
    let trimmed = suffix.trim();
    let usable = !trimmed.is_empty()
        && trimmed.len() <= MAX_SUFFIX_LEN
        && !trimmed.chars().any(|character| {
            matches!(character, '<' | '>' | ':' | '"' | '|' | '?' | '*' | '/' | '\\') || character < ' '
        })
        && !trimmed.ends_with(' ')
        && !trimmed.ends_with('.');
    if usable {
        trimmed.to_string()
    } else {
        FALLBACK_SUFFIX.to_string()
    }
}

/// `name`, then `stem{suffix}.ext`, `stem{suffix}2.ext`… — the "keep both" names.
///
/// Running out of candidate names is an error: returning the original path would
/// overwrite the very file the user asked to keep.
fn unique_target(directory: &Path, name: &OsStr, suffix: &str) -> Result<PathBuf, String> {
    let first = directory.join(name);
    if fs::symlink_metadata(&first).is_err() {
        return Ok(first);
    }
    let original = Path::new(name);
    let stem = original
        .file_stem()
        .map(OsStr::to_os_string)
        .unwrap_or_else(|| name.to_os_string());
    let extension = original.extension().map(OsStr::to_os_string);
    let suffix = if suffix.is_empty() { FALLBACK_SUFFIX } else { suffix };
    for index in 1..=MAX_SUFFIXES {
        let mut candidate = stem.clone();
        candidate.push(suffix);
        if index > 1 {
            candidate.push(index.to_string());
        }
        if let Some(extension) = &extension {
            candidate.push(".");
            candidate.push(extension);
        }
        if !valid_name(&candidate.to_string_lossy()) {
            return Err("The copy suffix produces an invalid file name".into());
        }
        let path = directory.join(candidate);
        if fs::symlink_metadata(&path).is_err() {
            return Ok(path);
        }
    }
    Err("Too many files with the same name".into())
}

fn file_size(path: &Path) -> u64 {
    fs::symlink_metadata(path)
        .map(|meta| if meta.is_dir() { 0 } else { meta.len() })
        .unwrap_or(0)
}

/// Replaces `target` with `source` without ever leaving the target missing.
///
/// The old file is moved aside first, hidden, and only deleted once the new one
/// is in place. If the new content landed, the replacement stands even when a
/// later cleanup step fails: rolling it back would delete the only good copy.
fn replace_with(source: &Path, target: &Path, cut: bool) -> io::Result<MoveState> {
    let backup = sibling(target, "old")?;
    fs::rename(target, &backup)?;
    // Windows does not hide a renamed file by itself; without this the backup
    // shows up in the listing when a later cleanup fails.
    file_op::hide(&backup);
    let result = if cut {
        move_path(source, target)
    } else {
        copy_tree(source, target).map(|()| MoveState::Complete)
    };
    finish_replace(result, &backup, target)
}

/// A complete new target always stands. Only an incomplete one is rolled back,
/// and if the rollback itself fails the surviving backup is named in the error.
fn finish_replace(
    result: io::Result<MoveState>,
    backup: &Path,
    target: &Path,
) -> io::Result<MoveState> {
    match result {
        Ok(state) => {
            let _ = remove_any(backup);
            Ok(state)
        }
        Err(error) => {
            // The target is incomplete, so the original has to come back. If that
            // fails, the backup is the only surviving copy: name it in the error.
            let _ = remove_any(target);
            match fs::rename(backup, target) {
                Ok(()) => Err(error),
                Err(restore) => Err(io::Error::other(format!(
                    "{error}; the original is kept as {} and could not be restored ({restore})",
                    backup.display()
                ))),
            }
        }
    }
}

/// A sibling path of `target` with a suffix, which must not already exist.
fn sibling(target: &Path, tag: &str) -> io::Result<PathBuf> {
    let parent = target.parent().ok_or_else(|| io::Error::other("invalid target"))?;
    let name = target.file_name().unwrap_or_else(|| OsStr::new("item"));
    for index in 0..1000 {
        let mut candidate = OsString::from(".__fly-");
        candidate.push(tag);
        candidate.push(index.to_string());
        candidate.push("-");
        candidate.push(name);
        let path = parent.join(candidate);
        if fs::symlink_metadata(&path).is_err() {
            return Ok(path);
        }
    }
    Err(io::Error::other("no free temporary name"))
}

/// Copies a file, or walks a folder. Links are skipped rather than followed: a
/// link on a crafted card can point at the host's own files.
fn copy_tree(from: &Path, to: &Path) -> io::Result<()> {
    let mut budget = MAX_COPIED;
    copy_entry(from, to, 0, &mut budget)
}

fn copy_entry(from: &Path, to: &Path, depth: usize, budget: &mut usize) -> io::Result<()> {
    if *budget == 0 {
        return Err(io::Error::other("too many files to copy"));
    }
    *budget -= 1;
    let metadata = fs::symlink_metadata(from)?;
    if metadata.is_symlink() {
        // Deliberately not copied: following it would read outside the volume.
        return Err(io::Error::other("symbolic links are not copied"));
    }
    if metadata.is_dir() {
        if depth >= MAX_DEPTH {
            return Err(io::Error::other("the folder is nested too deeply"));
        }
        fs::create_dir_all(to)?;
        for entry in fs::read_dir(from)? {
            let entry = entry?;
            copy_entry(&entry.path(), &to.join(entry.file_name()), depth + 1, budget)?;
        }
        Ok(())
    } else {
        fs::copy(from, to).map(|_| ())
    }
}

fn move_path(from: &Path, to: &Path) -> io::Result<MoveState> {
    match fs::rename(from, to) {
        Ok(()) => Ok(MoveState::Complete),
        // Only a cross-volume rename needs the copy-then-delete fallback. A same
        // volume failure (a file held open by Word, an access denial) says the
        // move cannot happen; copying would leave two copies and deleting the
        // source could then fail halfway through.
        Err(error) if error.raw_os_error() == Some(ERROR_NOT_SAME_DEVICE) => {
            copy_then_remove(from, to)
        }
        Err(error) => Err(error),
    }
}

/// Copy first, then delete the source. The copy is the deliverable; a failed
/// source deletion is reported as `SourceLeft` instead of undoing the copy.
fn copy_then_remove(from: &Path, to: &Path) -> io::Result<MoveState> {
    copy_tree(from, to)?;
    match remove_any(from) {
        Ok(()) => Ok(MoveState::Complete),
        Err(_) => Ok(MoveState::SourceLeft),
    }
}

fn remove_any(path: &Path) -> io::Result<()> {
    let metadata = fs::symlink_metadata(path)?;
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
#[path = "paste_tests.rs"]
mod tests;
