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

use super::{entries::{resolve, valid_name}, publication::{publish, verify_copies, Locations, Step}};
use crate::win32::{disk_transfer::Pinned, drop_files, file_op, ole::shell_path};
use file_op::{file_stamp, FileStamp};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    ffi::{OsStr, OsString},
    fs, io,
    path::{Path, PathBuf},
    sync::Mutex,
    time::{Duration, Instant},
};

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

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PasteOutcome {
    pub copied: usize,
    pub moved: usize,
    pub skipped: usize,
    pub partial: usize,
    pub results: Vec<ItemResult>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ItemResult {
    source: String,
    target: String,
    status: &'static str,
    backup: Option<String>,
    staging: Option<String>,
    error: Option<String>,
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
    let fingerprint = input.plan_id(device_id, &destination, &suffix)?;
    let nonce = || getrandom::u64().map_err(|e| e.to_string());
    let plan_id = format!("{:016x}{:016x}", nonce()?, nonce()?);
    let mut conflicts = Vec::new();
    for item in &input.items {
        let Some(target) = item.target else { continue };
        conflicts.push(PasteConflict {
            source: item.path.to_string_lossy().into_owned(),
            name: item.name.to_string_lossy().into_owned(),
            is_dir: item.source.is_dir,
            size: item.source.size,
            target_size: target.size,
            can_replace: !input.cut && item.can_replace(),
            copy_name: unique_target(&destination, &item.name, &suffix)
                .map(|path| {
                    path.file_name()
                        .map(|name| name.to_string_lossy().into_owned())
                        .unwrap_or_default()
                })
                .unwrap_or_default(),
        });
    }
    *PENDING.lock().map_err(|_| CHANGED)? = Some(Ticket {
        id: plan_id.clone(), fingerprint, issued: Instant::now(),
    });
    Ok(PastePlan { plan_id, items: input.items.len(), cut: input.cut, conflicts })
}

struct Ticket {
    id: String,
    fingerprint: String,
    issued: Instant,
}

static PENDING: Mutex<Option<Ticket>> = Mutex::new(None);
static RUNNING: Mutex<()> = Mutex::new(());

fn consume(slot: &mut Option<Ticket>, id: &str, now: Instant) -> Result<String, String> {
    if slot.as_ref().is_none_or(|ticket| ticket.id != id) {
        return Err(CHANGED.into());
    }
    let ticket = slot.take().ok_or(CHANGED)?;
    if now.duration_since(ticket.issued) > Duration::from_secs(120) {
        return Err(CHANGED.into());
    }
    Ok(ticket.fingerprint)
}

pub(crate) fn paste_into(
    device_id: &str,
    relative: &str,
    choices: &HashMap<String, String>,
    copy_suffix: &str,
    plan_id: &str,
) -> Result<PasteOutcome, String> {
    let _running = RUNNING.try_lock().map_err(|_| "A paste is already running")?;
    let fingerprint = consume(&mut *PENDING.lock().map_err(|_| CHANGED)?, plan_id, Instant::now())?;
    let destination = destination_path(device_id, relative)?;
    let suffix = checked_suffix(copy_suffix);
    let input = collect(&destination)?;
    input.verify_plan(&fingerprint, device_id, &destination, &suffix)?;
    for item in &input.items {
        if choices.get(item.path.to_string_lossy().as_ref()).is_some_and(|a| a == ACTION_REPLACE)
            && (input.cut || !item.can_replace())
        {
            return Err("Only separate regular files can be replaced. Skip or keep both.".into());
        }
    }
    let folder = Pinned::open(&destination, input.folder, false).map_err(|e| e.to_string())?;
    let destination_mount = source_mount(&destination)?;
    if destination_path(device_id, relative)? != destination { return Err(CHANGED.into()); }
    let mut outcome = PasteOutcome::default();
    let mut stopped = false;
    for item in input.items {
        let source = item.path.display().to_string();
        let action = choices.get(&source).map(String::as_str).unwrap_or(ACTION_COPY);
        let mut row = ItemResult {
            source, target: destination.join(&item.name).display().to_string(),
            status: "skipped", staging: None, backup: None, error: None,
        };
        if stopped || action == ACTION_SKIP {
            if stopped { row.status = "pending"; }
            outcome.skipped += 1;
        } else {
            let result = (|| {
                if source_mount(&item.path)? != item.mount || source_mount(&destination)? != destination_mount
                    || with_clipboard(|cb| Ok(cb.sequence()))? != input.sequence
                {
                    return Err(CHANGED.to_string());
                }
                let target = if action == ACTION_REPLACE {
                    destination.join(&item.name)
                } else {
                    unique_target(&destination, &item.name, &suffix)?
                };
                row.target = target.display().to_string();
                folder.verify(&destination).map_err(|e| e.to_string())?;
                let original = item.target.filter(|_| action == ACTION_REPLACE);
                transfer(&item, &folder, &target, original, input.cut, &mut row)
                    .map_err(|e| e.to_string())
            })();
            match result {
                Ok(()) if input.cut => { outcome.moved += 1; row.status = "moved"; }
                Ok(()) => { outcome.copied += 1; row.status = "copied"; }
                Err(error) => {
                    row.error = Some(error);
                    row.status = "check";
                    outcome.partial += 1;
                    stopped = true;
                }
            }
        }
        outcome.results.push(row);
    }
    // Invalidate the selection even after an interrupted move. Never authorize
    // a second attempt against whatever now occupies the same clipboard paths.
    if input.cut {
        if let Ok(mut slot) = SELECTION.lock() {
            if slot.as_ref().is_some_and(|s| s.sequence == input.sequence) { *slot = None; }
        }
    }
    if input.cut && outcome.moved == input.count && outcome.partial == 0 {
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
    let (device, destination) = resolve(device_id, relative)?;
    // An explicit external root is a pinned parent only. Do not turn an
    // alias resolving back to a root into permission to write there.
    if destination.file_name().is_none() {
        if !relative.is_empty() { return Err(CHANGED.into()); }
        if device.id.starts_with("local-") { return Err("DISK_LOCAL_ROOT".into()); }
    }
    // `resolve` returns a verbatim path; the shell formats and the comparison
    // below both work in drive-letter form.
    let destination = PathBuf::from(shell_path(&destination));
    if !destination.is_dir() {
        return Err("This is not a folder".into());
    }
    Ok(destination)
}

const CHANGED: &str = "The clipboard, source or destination changed. Check both locations before continuing.";

#[derive(Serialize)]
struct ClipboardItem {
    path: PathBuf,
    mount: String,
    #[serde(skip)]
    name: OsString,
    source: FileStamp,
    target: Option<FileStamp>,
    children: Vec<Child>,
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
    verify_selection(&sources, sequence, cut)?;
    let input = inspect_sources(destination, sources, cut, sequence)?;
    // Match the snapshot that will actually be submitted, not just an earlier stat.
    let slot = SELECTION.lock().map_err(|_| CHANGED)?;
    if let Some(selection) = slot.as_ref().filter(|s| s.sequence == sequence) {
        if !input.items.iter().all(|item| selection.items.iter()
            .any(|(path, stamp)| *path == item.path && *stamp == item.source))
        {
            return Err(CHANGED.into());
        }
    } else if cut { return Err(CHANGED.into()); }
    Ok(input)
}

#[cfg(not(test))]
fn source_mount(path: &Path) -> Result<String, String> {
    let letter = path.to_str().and_then(|s| s.chars().next()).ok_or(CHANGED)?;
    crate::win32::volume::mount_key(letter).ok_or_else(|| CHANGED.to_string())
}

// File-level unit fixtures must never query the machine's actual mounts.
#[cfg(test)]
fn source_mount(path: &Path) -> Result<String, String> {
    if !path.starts_with(std::env::temp_dir()) { return Err(CHANGED.into()); }
    Ok("isolated-test-mount".into())
}

struct Selection {
    device: String,
    sequence: u32,
    cut: bool,
    items: Vec<(PathBuf, FileStamp)>,
}

static SELECTION: Mutex<Option<Selection>> = Mutex::new(None);

pub(super) fn record_selection(
    device: &str, paths: &[PathBuf], stamps: Vec<FileStamp>, cut: bool,
    write: impl FnOnce() -> Result<u32, String>,
) -> Result<(), String> {
    let mut slot = SELECTION.lock().map_err(|_| CHANGED)?;
    let sequence = write()?;
    if sequence == 0 { return Err(CHANGED.into()); }
    let items = paths.iter().map(|path| PathBuf::from(shell_path(path))).zip(stamps).collect();
    *slot = Some(Selection { device: device.into(), sequence, cut, items });
    Ok(())
}

fn verify_selection(sources: &[PathBuf], sequence: u32, cut: bool) -> Result<(), String> {
    let slot = SELECTION.lock().map_err(|_| CHANGED)?;
    let Some(selection) = slot.as_ref().filter(|s| s.sequence == sequence) else {
        return if cut {
            Err("DISK_CUT_IN_EXPLORER".into())
        } else { Ok(()) };
    };
    if selection.cut != cut || selection.items.len() != sources.len() { return Err(CHANGED.into()); }
    super::devices::device_by_id(&selection.device)?;
    for ((expected, stamp), source) in selection.items.iter().zip(sources) {
        if source != expected || file_stamp(source).ok() != Some(*stamp) {
            return Err(CHANGED.into());
        }
    }
    Ok(())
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
    let mut budget = MAX_COPIED;
    let cut_mount = if cut { Some(source_mount(destination)?) } else { None };
    let folder = file_stamp(destination).map_err(|error| error.to_string())?;
    for source in sources {
        let path = PathBuf::from(shell_path(&source));
        if !local_path(&path) || path.file_name().is_none() {
            return Err("Invalid clipboard path".into());
        }
        let source = file_stamp(&path).map_err(|error| error.to_string())?;
        let mount = source_mount(&path)?;
        if cut && (source.is_dir || source.id.0 != folder.id.0 || cut_mount.as_ref() != Some(&mount)) {
            return Err("DISK_CUT_IN_EXPLORER".into());
        }
        let source_key = comparable(&path).ok_or(CHANGED)?;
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
        let children = snapshot_tree(&path, source, 0, &mut budget).map_err(|e| e.to_string())?;
        items.push(ClipboardItem { path, mount, name, source, target, children });
    }
    if file_stamp(destination).ok() != Some(folder) { return Err(CHANGED.into()); }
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

#[derive(Serialize)]
struct Child {
    name: String,
    stamp: FileStamp,
    children: Vec<Child>,
}

fn snapshot_tree(path: &Path, stamp: FileStamp, depth: usize, budget: &mut usize) -> io::Result<Vec<Child>> {
    if *budget == 0 || depth > MAX_DEPTH {
        return Err(io::Error::other("Folder exceeds paste limits"));
    }
    *budget -= 1;
    let mut children = Vec::new();
    if stamp.is_dir {
        let pinned = Pinned::open(path, stamp, false)?;
        for entry in fs::read_dir(path)? {
            let entry = entry?;
            let name = entry.file_name().into_string().map_err(|_| io::Error::other(CHANGED))?;
            if !valid_name(&name) { return Err(io::Error::other(CHANGED)); }
            let child = file_stamp(&entry.path())?;
            children.push(Child {
                name, stamp: child, children: snapshot_tree(&entry.path(), child, depth + 1, budget)?,
            });
        }
        pinned.verify(path)?;
        if pinned.stamp()? != stamp { return Err(io::Error::other(CHANGED)); }
        children.sort_by(|a, b| a.name.cmp(&b.name));
    }
    Ok(children)
}

fn local_path(path: &Path) -> bool {
    use std::path::{Component, Prefix};
    let mut parts = path.components();
    matches!(parts.next(), Some(Component::Prefix(p)) if matches!(p.kind(), Prefix::Disk(_)))
        && matches!(parts.next(), Some(Component::RootDir))
        && parts.all(|p| matches!(p, Component::Normal(s) if s.to_str().is_some_and(valid_name)))
}

fn leaf(path: &Path) -> io::Result<&OsStr> {
    path.file_name().ok_or_else(|| io::Error::other(CHANGED))
}

fn transfer(
    item: &ClipboardItem, folder: &Pinned, target: &Path, original: Option<FileStamp>,
    cut: bool, row: &mut ItemResult,
) -> io::Result<()> {
    if original.is_some() && (!item.can_replace() || original != item.target) {
        return Err(io::Error::other(CHANGED));
    }
    if source_mount(&item.path).map_err(io::Error::other)? != item.mount {
        return Err(io::Error::other(CHANGED));
    }
    let source = Pinned::open(&item.path, item.source, cut)?;
    if cut {
        // A move is one non-replacing rename by handle. Never retry a denied
        // or cross-volume move by copying and deleting the source by name.
        if original.is_some() || item.source.is_dir || item.source.id.0 != folder.stamp()?.id.0 {
            return Err(io::Error::other("DISK_CUT_IN_EXPLORER"));
        }
        source.verify(&item.path)?;
        source.rename(folder, leaf(target)?)?;
        return source.verify(target);
    }
    if item.source.is_dir {
        if original.is_some() { return Err(io::Error::other(CHANGED)); }
        let mut completed = Vec::new();
        copy_directory(&item.path, &source, &item.children, folder, target, &mut completed)?;
        return verify_copies(&completed, file_stamp);
    }
    source.check_stream()?;
    let staging = sibling(target, "copy")?;
    let staged = folder.create(leaf(&staging)?, false)?;
    row.staging = Some(staging.display().to_string());
    source.copy_into(&staged, item.source)?;
    let staged_stamp = staged.stamp()?;
    let old = original.map(|stamp| Pinned::open(target, stamp, true)).transpose()?;
    let backup = sibling(target, "old")?;
    let original_handle = || old.as_ref().ok_or_else(|| io::Error::other(CHANGED));
    let parent = target.parent().ok_or_else(|| io::Error::other(CHANGED))?;
    let mut locations = Locations::default();
    let result = publish(old.is_some(), &mut locations, |step| {
        folder.verify(parent)?;
        match step {
            Step::VerifyStaging => {
                staged.verify(&staging)?;
                source.verify(&item.path)?;
                if staged.stamp()? != staged_stamp || source.stamp()? != item.source {
                    return Err(io::Error::other(CHANGED));
                }
                Ok(())
            }
            Step::KeepOriginal => {
                let old = original_handle()?;
                old.verify(target)?;
                old.rename(folder, leaf(&backup)?)
            }
            Step::VerifyBackup => original_handle()?.verify(&backup),
            Step::Publish => staged.rename(folder, leaf(target)?),
            Step::VerifyTarget => {
                staged.verify(target)?;
                if let Some(old) = &old { old.verify(&backup)?; }
                Ok(())
            }
            Step::Restore => original_handle()?.rename(folder, leaf(target)?),
            Step::VerifyRestored => original_handle()?.verify(target),
        }
    });
    row.backup = locations.backup.then(|| backup.display().to_string());
    if !locations.staging { row.staging = None; }
    result
}

fn copy_directory(
    path: &Path, source: &Pinned, children: &[Child], parent: &Pinned, target: &Path,
    completed: &mut Vec<(PathBuf, FileStamp)>,
) -> io::Result<()> {
    let out = parent.create(leaf(target)?, true)?;
    for child in children {
        source.verify(path)?;
        out.verify(target)?;
        let from = path.join(&child.name);
        let to = target.join(&child.name);
        let input = Pinned::open(&from, child.stamp, false)?;
        if child.stamp.is_dir {
            copy_directory(&from, &input, &child.children, &out, &to, completed)?;
        } else {
            input.check_stream()?;
            let output = out.create(leaf(&to)?, false)?;
            input.copy_into(&output, child.stamp)?;
            output.verify(&to)?;
            let written = output.stamp()?;
            // The last writer's close can finalize NTFS timestamps. Compare
            // identity and length across close, then retain the complete stamp.
            drop(output);
            let closed = file_stamp(&to)?;
            if closed.id != written.id || closed.size != written.size {
                return Err(io::Error::other(CHANGED));
            }
            completed.push((to, closed));
        }
    }
    // Keep incomplete folders in place on failure. No recovery path traverses
    // them to remove newly arrived items, even if cleanup was interrupted.
    out.verify(target)?;
    completed.push((target.to_owned(), out.stamp()?));
    Ok(())
}

fn sibling(target: &Path, tag: &str) -> io::Result<PathBuf> {
    let parent = target.parent().ok_or_else(|| io::Error::other("invalid target"))?;
    let nonce = getrandom::u64().map_err(|error| io::Error::other(error.to_string()))?;
    Ok(parent.join(format!(".__fly-{tag}-{nonce:016x}")))
}

#[cfg(test)]
#[path = "paste_tests.rs"]
mod tests;
