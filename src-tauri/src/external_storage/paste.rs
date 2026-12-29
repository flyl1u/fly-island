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
use file_op::{file_stamp, FileStamp};
use serde::Serialize;
use sha2::{Digest, Sha256};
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
    pub can_replace: bool,
    /// The name "save as a copy" would create, so the dialog can name it up front.
    pub copy_name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PastePlan {
    pub plan_id: String,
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

/// Lists clashes without writing to disk. Bind both paths and underlying objects
/// to the dialog, including when there are no questions to ask.
pub(crate) fn plan_paste(
    device_id: &str,
    relative: &str,
    copy_suffix: &str,
) -> Result<PastePlan, String> {
    let destination = destination_path(device_id, relative)?;
    let suffix = checked_suffix(copy_suffix);
    let input = collect(&destination)?;
    let plan_id = input.plan_id(device_id, &destination, &suffix)?;
    let mut conflicts = Vec::new();
    for item in &input.items {
        let Some(target) = item.target else { continue };
        conflicts.push(PasteConflict {
            source: item.path.to_string_lossy().into_owned(),
            name: item.name.to_string_lossy().into_owned(),
            is_dir: item.source.is_dir,
            size: item.source.size,
            target_size: target.size,
            can_replace: item.can_replace(),
            copy_name: unique_target(&destination, &item.name, &suffix)
                .map(|path| {
                    path.file_name()
                        .map(|name| name.to_string_lossy().into_owned())
                        .unwrap_or_default()
                })
                .unwrap_or_default(),
        });
    }
    Ok(PastePlan { plan_id, items: input.items.len(), cut: input.cut, conflicts })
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
    plan_id: &str,
) -> Result<PasteOutcome, String> {
    let destination = destination_path(device_id, relative)?;
    let suffix = checked_suffix(copy_suffix);
    let input = collect(&destination)?;
    input.verify_plan(plan_id, device_id, &destination, &suffix)?;
    // Validate the whole set before moving even one file. Older clients may
    // send "replace all" for a directory containing the only surviving copies.
    for item in &input.items {
        if choices.get(item.path.to_string_lossy().as_ref()).is_some_and(|a| a == ACTION_REPLACE)
            && !item.can_replace()
        {
            return Err("Only separate regular files can be replaced. Skip or keep both.".into());
        }
    }
    let cut = input.cut;
    let mut outcome = PasteOutcome::default();
    for item in input.items {
        let action = choices
            .get(&item.path.to_string_lossy().into_owned())
            .map(String::as_str)
            .unwrap_or(ACTION_COPY);
        if action == ACTION_SKIP {
            outcome.skipped += 1;
            continue;
        }
        let plain = destination.join(&item.name);
        let replace = action == ACTION_REPLACE && item.target.is_some();
        // An earlier item may have changed this source or claimed the same target.
        if file_stamp(&item.path).ok() != Some(item.source)
            || file_stamp(&destination).map(|stamp| stamp.id).ok() != Some(input.folder.id)
        {
            return Err(CHANGED.into());
        }
        let result = if let Some(original) = item.target.filter(|_| replace) {
            replace_with(&item.path, &plain, cut, original)
        } else {
            let target = unique_target(&destination, &item.name, &suffix)?;
            transfer(&item.path, &target, cut)
        };
        let state = result.map_err(|error| format!("Cannot paste {}: {error}", item.path.display()))?;
        if cut {
            outcome.moved += 1;
            if state == MoveState::SourceLeft {
                outcome.partial += 1;
            }
        } else {
            outcome.copied += 1;
        }
    }

    // A partially moved source must stay on the clipboard so it can be moved again.
    if cut && outcome.moved == input.count && outcome.partial == 0 {
        let _ = with_clipboard(|clipboard| {
            if clipboard.sequence() == input.sequence {
                clipboard.clear();
            }
            Ok(())
        });
    }
    Ok(outcome)
}

fn destination_path(device_id: &str, relative: &str) -> Result<PathBuf, String> {
    let (_, destination) = resolve(device_id, relative)?;
    if destination.file_name().is_none() {
        return Err("The volume root cannot be a paste destination".into());
    }
    // `resolve` returns a verbatim path; the shell formats and the comparison
    // below both work in drive-letter form.
    let destination = PathBuf::from(shell_path(&destination));
    if !destination.is_dir() {
        return Err("This is not a folder".into());
    }
    Ok(destination)
}

const CHANGED: &str = "The clipboard, source or destination changed. Please paste again.";

#[derive(Serialize)]
struct ClipboardItem {
    path: PathBuf,
    #[serde(skip)]
    name: OsString,
    source: FileStamp,
    target: Option<FileStamp>,
}

impl ClipboardItem {
    fn can_replace(&self) -> bool {
        !self.source.is_dir && self.target.is_some_and(|t| !t.is_dir && t.id != self.source.id)
    }
}

#[derive(Serialize)]
struct PasteInput {
    items: Vec<ClipboardItem>,
    count: usize,
    cut: bool,
    sequence: u32,
    folder: FileStamp,
}

impl PasteInput {
    fn plan_id(&self, device: &str, destination: &Path, suffix: &str) -> Result<String, String> {
        let bytes = serde_json::to_vec(&(device, destination, suffix, self))
            .map_err(|error| error.to_string())?;
        Ok(format!("{:x}", Sha256::digest(bytes)))
    }

    fn verify_plan(&self, id: &str, device: &str, destination: &Path, suffix: &str) -> Result<(), String> {
        if self.plan_id(device, destination, suffix)? != id {
            return Err(CHANGED.into());
        }
        Ok(())
    }
}

/// Opens the clipboard, runs `read`, then always closes it again.
fn with_clipboard<T>(read: impl FnOnce(&drop_files::Clipboard) -> Result<T, String>) -> Result<T, String> {
    drop_files::with_clipboard(read)
}

/// The clipboard entries that could actually land in `destination`, plus whether it was a cut.
fn collect(destination: &Path) -> Result<PasteInput, String> {
    let (sources, cut, sequence) = with_clipboard(|clipboard| {
        Ok((clipboard.file_list()?, clipboard.drop_effect_is_move(), clipboard.sequence()))
    })?;
    if sequence == 0 {
        return Err("Cannot verify the clipboard contents".into());
    }
    inspect_sources(destination, sources, cut, sequence)
}

fn inspect_sources(destination: &Path, sources: Vec<PathBuf>, cut: bool, sequence: u32) -> Result<PasteInput, String> {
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
    let count = sources.len();
    let mut items = Vec::with_capacity(count);
    for source in sources {
        let path = PathBuf::from(shell_path(&source));
        if !path.is_absolute() {
            return Err("Invalid clipboard path".into());
        }
        let source = file_stamp(&path).map_err(|error| error.to_string())?;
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
        if !name.to_str().is_some_and(valid_name) {
            return Err("Invalid clipboard file name".into());
        }
        let target = match file_stamp(&destination.join(&name)) {
            Ok(stamp) => Some(stamp),
            Err(error) if error.kind() == io::ErrorKind::NotFound => None,
            Err(error) => return Err(error.to_string()),
        };
        items.push(ClipboardItem { path, name, source, target });
    }
    let folder = file_stamp(destination).map_err(|error| error.to_string())?;
    Ok(PasteInput { items, count, cut, sequence, folder })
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

/// A replacement cannot move a source's ancestor out from under it.
fn same_item(left: &Path, right: &Path) -> bool {
    match (comparable(left), comparable(right)) {
        (Some(left), Some(right)) => contains(&left, &right) || contains(&right, &left),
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
    if vacant(&first)? {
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
        if vacant(&path)? {
            return Ok(path);
        }
    }
    Err("Too many files with the same name".into())
}

fn vacant(path: &Path) -> Result<bool, String> {
    match fs::symlink_metadata(path) {
        Ok(_) => Ok(false),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(true),
        Err(error) => Err(error.to_string()),
    }
}

fn transfer(source: &Path, target: &Path, cut: bool) -> io::Result<MoveState> {
    if cut {
        move_path(source, target)
    } else {
        copy_tree(source, target).map(|_| MoveState::Complete)
    }
}

/// Keep the original attributes intact, including the user's hidden bit. The
/// backup stays discoverable by name if a concurrent writer prevents rollback.
fn replace_with(source: &Path, target: &Path, cut: bool, original: FileStamp) -> io::Result<MoveState> {
    let backup = sibling(target, "old")?;
    if original.is_dir || file_stamp(source)?.is_dir || same_item(source, target) || file_stamp(target)? != original {
        return Err(io::Error::other(CHANGED));
    }
    file_op::rename_new(target, &backup)?;
    let result = if file_stamp(&backup).ok() == Some(original) {
        transfer(source, target, cut)
    } else {
        Err(io::Error::other(CHANGED))
    };
    finish_replace(result, &backup, target, original)
}

fn finish_replace(
    result: io::Result<MoveState>,
    backup: &Path,
    target: &Path,
    original: FileStamp,
) -> io::Result<MoveState> {
    match result {
        Ok(state) => {
            // Never undo a committed cut. The new target may be the only good copy.
            let cleanup = if file_stamp(backup).ok() != Some(original) {
                Err(io::Error::other(CHANGED))

            } else {
                fs::remove_file(backup)
            };
            cleanup.map_err(|error| io::Error::other(format!(
                "Paste completed but could not clean up {}: {error}", backup.display()
            )))?;
            Ok(state)
        }
        Err(error) => {
            // All transfers publish without overwrite. A target here belongs to
            // someone else; never delete it or replace it to make room.
            match file_op::rename_new(backup, target) {
                Ok(()) => Err(error),
                Err(restore) => Err(io::Error::other(format!(
                    "{error}; could not restore the original from {} ({restore})", backup.display()
                ))),
            }
        }
    }
}

fn sibling(target: &Path, tag: &str) -> io::Result<PathBuf> {
    let parent = target.parent().ok_or_else(|| io::Error::other("invalid target"))?;
    let nonce = getrandom::u64().map_err(|error| io::Error::other(error.to_string()))?;
    Ok(parent.join(format!(".__fly-{tag}-{nonce:016x}")))
}

type Copied = Vec<(PathBuf, FileStamp)>;

/// Copy into a private sibling, then publish the completed result without
/// overwrite. On failure report any partial copy instead of deleting by path.
fn copy_tree(from: &Path, to: &Path) -> io::Result<Copied> {
    let staging = sibling(to, "copy")?;
    let mut copied = Vec::new();
    let result = copy_entry(from, &staging, 0, &mut copied)
        .and_then(|()| file_op::rename_new(&staging, to));
    if let Err(error) = result {
        if fs::symlink_metadata(&staging).is_ok() {
            return Err(io::Error::other(format!(
                "{error}; check the unfinished copy at {}", staging.display()
            )));
        }
        return Err(error);
    }
    Ok(copied)
}

fn copy_entry(from: &Path, to: &Path, depth: usize, copied: &mut Copied) -> io::Result<()> {
    if copied.len() + depth >= MAX_COPIED {
        return Err(io::Error::other("too many files to copy"));
    }
    let stamp = file_stamp(from)?;
    if stamp.is_dir {
        if depth >= MAX_DEPTH {
            return Err(io::Error::other("the folder is nested too deeply"));
        }
        fs::create_dir(to)?;
        for entry in fs::read_dir(from)? {
            let entry = entry?;
            copy_entry(&entry.path(), &to.join(entry.file_name()), depth + 1, copied)?;
        }
    } else {
        file_op::copy_new(from, to)?;
    }
    if file_stamp(from)? != stamp {
        return Err(io::Error::other(CHANGED));
    }
    // Postorder lets cut cleanup remove empty directories without ever walking
    // the source tree a second time or deleting files that arrived meanwhile.
    copied.push((from.to_owned(), stamp));
    Ok(())
}

fn move_path(from: &Path, to: &Path) -> io::Result<MoveState> {
    match file_op::rename_new(from, to) {
        Ok(()) => Ok(MoveState::Complete),
        Err(error) if error.raw_os_error() == Some(ERROR_NOT_SAME_DEVICE) => {
            copy_then_remove(from, to)
        }
        Err(error) => Err(error),
    }
}

fn copy_then_remove(from: &Path, to: &Path) -> io::Result<MoveState> {
    let copied = copy_tree(from, to)?;
    Ok(remove_copied(copied))
}

fn remove_copied(copied: Copied) -> MoveState {
    for (path, stamp) in copied {
        let Ok(current) = file_stamp(&path) else { return MoveState::SourceLeft };
        let result = if stamp.is_dir && current.is_dir && stamp.id == current.id {
            fs::remove_dir(&path)
        } else if !stamp.is_dir && stamp == current {
            fs::remove_file(&path)
        } else {
            return MoveState::SourceLeft;
        };
        if result.is_err() {
            return MoveState::SourceLeft;
        }
    }
    MoveState::Complete
}

#[cfg(test)]
#[path = "paste_tests.rs"]
mod tests;
