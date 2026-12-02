//! The Claude Code and Codex session files changed in the last hours, for the session list
//! (session_scan.rs), which asks every second.
//!
//! Listing every project and date folder and stat-ing every transcript each time was most of the
//! island's idle CPU (#147): hundreds of folder reads and file opens a second, nearly all for
//! files untouched for days. Each tree is now listed again only when a change notification on it
//! fired (tree_watch.rs), or every `FULL_RESCAN` in case one was missed. In between only the
//! files already inside the window are stat-ed, as an agent appending through an open handle may
//! not raise a notification until the handle closes.

use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::{Mutex, PoisonError},
    time::{Duration, Instant},
};

use super::snapshot::system_time_to_unix_millis;
use crate::win32::tree_watch::TreeWatch;

/// Listings older than this are made again even without a notification.
const FULL_RESCAN: Duration = Duration::from_secs(10);
/// Homes remembered at once (the user's own, plus test folders in tests).
const MAX_HOMES: usize = 8;

/// Provider, path and modification time (Unix milliseconds) of a session file.
pub(super) type SessionFile = (&'static str, PathBuf, i64);

#[derive(Default)]
struct TreeListing {
    watch: Option<TreeWatch>,
    /// Every session file in the tree with its modification time, in listing order.
    files: Vec<(PathBuf, i64)>,
    listed_at: Option<Instant>,
}

impl TreeListing {
    /// The files changed within `window_ms`, listing the tree again first when it may have changed.
    fn recent(&mut self, root: &Path, list: fn(&Path) -> Vec<PathBuf>, now: i64, window_ms: i64) -> Vec<(PathBuf, i64)> {
        let changed = match self.watch.as_mut().map(TreeWatch::take_changed) {
            Some(Some(changed)) => changed,
            // The watch broke (the folder went away): drop it and look again.
            Some(None) => {
                self.watch = None;
                true
            }
            // Not watched because the folder was missing: list it once it appears.
            None => root.is_dir(),
        };
        if changed || self.listed_at.is_none_or(|listed| listed.elapsed() >= FULL_RESCAN) {
            // Watch before listing, so a change made during the listing is seen next time.
            if self.watch.is_none() {
                self.watch = TreeWatch::new(root);
            }
            self.files = list(root).into_iter().filter_map(|path| modified(&path).map(|time| (path, time))).collect();
            self.listed_at = Some(Instant::now());
        } else {
            self.files.retain_mut(|(path, time)| {
                if now - *time > window_ms {
                    return true;
                }
                modified(path).map(|fresh| *time = fresh).is_some()
            });
        }
        self.files.iter().filter(|(_, time)| now - time <= window_ms).cloned().collect()
    }
}

#[derive(Default)]
struct HomeListing {
    claude: TreeListing,
    codex: TreeListing,
}

static LISTINGS: Mutex<Option<HashMap<PathBuf, HomeListing>>> = Mutex::new(None);

/// Session files of `home_dir` changed within `window_ms`: Claude Code's first, then Codex's from
/// the newest date folder back.
pub(super) fn recent_session_files(home_dir: &Path, now: i64, window_ms: i64) -> Vec<SessionFile> {
    let mut listings = LISTINGS.lock().unwrap_or_else(PoisonError::into_inner);
    let listings = listings.get_or_insert_with(HashMap::new);
    if !listings.contains_key(home_dir) && listings.len() >= MAX_HOMES {
        listings.clear();
    }
    let home = listings.entry(home_dir.to_path_buf()).or_default();
    let claude = home.claude.recent(&home_dir.join(".claude").join("projects"), claude_files, now, window_ms);
    let codex = home.codex.recent(&home_dir.join(".codex").join("sessions"), codex_files, now, window_ms);
    claude
        .into_iter()
        .map(|(path, time)| ("claudeCode", path, time))
        .chain(codex.into_iter().map(|(path, time)| ("codex", path, time)))
        .collect()
}

fn modified(path: &Path) -> Option<i64> {
    fs::metadata(path)
        .ok()
        .filter(|metadata| metadata.is_file())
        .and_then(|metadata| metadata.modified().ok())
        .and_then(system_time_to_unix_millis)
}

fn is_jsonl(path: &Path) -> bool {
    path.extension().is_some_and(|extension| extension == "jsonl")
}

/// `<projects>/<project>/<session>.jsonl`; subagent transcripts live in subfolders.
fn claude_files(projects: &Path) -> Vec<PathBuf> {
    read_dir_paths(projects).iter().flat_map(|project| read_dir_paths(project)).filter(|path| is_jsonl(path)).collect()
}

/// Rollouts stay in the date folder where the thread started, even when resumed days later, so
/// every date folder is listed and files are judged by their own time, never the folder's date.
fn codex_files(sessions: &Path) -> Vec<PathBuf> {
    let mut days = Vec::new();
    for year in read_dir_paths(sessions) {
        for month in read_dir_paths(&year) {
            days.extend(read_dir_paths(&month));
        }
    }
    days.sort();
    days.iter().rev().flat_map(|day| read_dir_paths(day)).filter(|path| is_jsonl(path)).collect()
}

fn read_dir_paths(dir: &Path) -> Vec<PathBuf> {
    fs::read_dir(dir)
        .map(|entries| entries.flatten().map(|entry| entry.path()).collect())
        .unwrap_or_default()
}
