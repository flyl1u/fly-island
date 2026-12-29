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
    cmp::Reverse,
    collections::{BinaryHeap, HashMap},
    fs::{self, File},
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    sync::{Mutex, PoisonError},
    time::{Duration, Instant},
};

use super::{sessions::parse_timestamp_ms, snapshot::system_time_to_unix_millis};
use crate::win32::tree_watch::TreeWatch;

/// Listings older than this are made again even without a notification.
const FULL_RESCAN: Duration = Duration::from_secs(10);
/// Homes remembered at once (the user's own, plus test folders in tests).
const MAX_HOMES: usize = 8;

/// Even on first launch, don't open every old rollout to find out whether its mtime froze.
const MAX_PROBES: usize = 24;
/// Use spare slots in existing directory scans to check the cold-start overflow once.
const MAX_BACKFILL: usize = 8;
const PROBE_BYTES: u64 = 64 * 1024;

/// Provider, path and last activity (Unix milliseconds) of a session file.
pub(super) type SessionFile = (&'static str, PathBuf, i64);

#[derive(Clone, Copy)]
struct FileInfo {
    modified: i64,
    len: u64,
    updated: i64,
    deferred: bool,
}

impl FileInfo {
    fn read(path: &Path) -> Option<Self> {
        let metadata = fs::metadata(path).ok().filter(|metadata| metadata.is_file())?;
        let modified = system_time_to_unix_millis(metadata.modified().ok()?)?;
        Some(Self { modified, len: metadata.len(), updated: modified, deferred: false })
    }
}

#[derive(PartialEq, Eq, PartialOrd, Ord)]
enum Probe {
    Deferred,
    Rewrite,
    Cold,
    OutsideWindow,
    Changed,
}

#[derive(Default)]
struct CodexProbes {
    // A small min-heap: keep changed files first, then the newest stale candidates.
    pending: BinaryHeap<Reverse<(Probe, i64, usize)>>,
    observed_change: bool,
    backfill: bool,
}

impl CodexProbes {
    fn consider(&mut self, info: &mut FileInfo, previous: Option<FileInfo>, index: usize, cutoff: i64, signaled: bool) {
        let reason = match previous {
            Some(old) if old.modified == info.modified && old.len == info.len => {
                *info = old;
                if old.deferred && self.backfill {
                    Probe::Deferred
                } else if signaled && old.updated > old.modified && old.updated >= cutoff {
                    Probe::Rewrite
                } else {
                    return;
                }
            }
            previous => {
                self.observed_change = true;
                if let Some(old) = previous.filter(|old| old.modified == info.modified && old.len < info.len) {
                    // A partial append may push the last complete event out of the probe.
                    info.updated = old.updated;
                }
                if previous.is_some_and(|old| old.modified == info.modified || info.modified < cutoff) {
                    Probe::Changed
                } else if info.modified < cutoff {
                    Probe::OutsideWindow
                } else if previous.is_none() {
                    Probe::Cold
                } else {
                    return;
                }
            }
        };
        // An eviction is not a negative result. Only clear this after actually probing.
        if reason != Probe::Rewrite {
            info.deferred = true;
        }
        self.pending.push(Reverse((reason, info.updated, index)));
        if self.pending.len() > MAX_PROBES {
            self.pending.pop();
        }
    }

    fn apply(self, files: &mut [(PathBuf, FileInfo)], now: i64) {
        let mut remaining = MAX_BACKFILL;
        // Highest priority first, then the newest deferred candidates.
        for Reverse((reason, _, index)) in self.pending.into_sorted_vec() {
            if reason == Probe::Deferred {
                if remaining == 0 {
                    break;
                }
                remaining -= 1;
            }
            // A rewrite can keep both length and mtime. Only recheck recovered rows on an
            // unexplained change signal, never on idle polls or periodic directory listings.
            if reason == Probe::Rewrite && self.observed_change {
                continue;
            }
            let (path, info) = &mut files[index];
            info.deferred = false;
            if let Some(time) = codex_event_time(path, info.len, now) {
                info.updated = info.modified.max(time);
            }
        }
    }
}

#[derive(Default)]
struct TreeListing {
    watch: Option<TreeWatch>,
    files: Vec<(PathBuf, FileInfo)>,
    listed_at: Option<Instant>,
    backfill_at: Option<Instant>,
}

impl TreeListing {
    /// The files changed within `window_ms`, listing the tree again first when it may have changed.
    fn recent(&mut self, root: &Path, provider: &'static str, now: i64, window_ms: i64) -> Vec<SessionFile> {
        let signal = self.watch.as_mut().map(TreeWatch::take_changed);
        let changed = match signal {
            Some(Some(changed)) => changed,
            // The watch broke (the folder went away): drop it and look again.
            Some(None) => {
                self.watch = None;
                true
            }
            // Not watched because the folder was missing: list it once it appears.
            None => root.is_dir(),
        };
        let codex = provider == "codex";
        let periodic = self.listed_at.is_none_or(|listed| listed.elapsed() >= FULL_RESCAN);
        // Notifications can keep postponing the periodic listing. Let a notified listing
        // take its place, but don't turn a busy tree into a high-frequency history scan.
        let backfill = codex && (periodic || (changed && self.backfill_at.is_none_or(|at| at.elapsed() >= FULL_RESCAN)));
        let mut probes = CodexProbes { backfill, ..CodexProbes::default() };
        let mut refresh = |path: &Path, previous: Option<FileInfo>, index: usize| {
            let mut info = FileInfo::read(path)?;
            if codex {
                probes.consider(&mut info, previous, index, now - window_ms, signal == Some(Some(true)));
            }
            Some(info)
        };
        if changed || periodic {
            // Watch before listing, so a change made during the listing is seen next time.
            if self.watch.is_none() {
                self.watch = TreeWatch::new(root);
            }
            let mut previous = HashMap::new();
            if codex {
                previous.extend(self.files.drain(..));
            } else {
                self.files.clear();
            }
            for path in if codex { codex_files(root) } else { claude_files(root) } {
                if let Some(info) = refresh(&path, previous.get(&path).copied(), self.files.len()) {
                    self.files.push((path, info));
                }
            }
            self.listed_at = Some(Instant::now());
            if backfill {
                self.backfill_at = self.listed_at;
            }
        } else {
            let mut index = 0;
            self.files.retain_mut(|(path, info)| {
                if now - info.updated <= window_ms {
                    let Some(fresh) = refresh(path, Some(*info), index) else { return false };
                    *info = fresh;
                }
                index += 1;
                true
            });
        }
        probes.apply(&mut self.files, now);
        self.files.iter().filter(|(_, info)| now - info.updated <= window_ms)
            .map(|(path, info)| (provider, path.clone(), info.updated)).collect()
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
    let mut files = home.claude.recent(&home_dir.join(".claude").join("projects"), "claudeCode", now, window_ms);
    files.extend(home.codex.recent(&home_dir.join(".codex").join("sessions"), "codex", now, window_ms));
    files
}

/// A Windows writer can hold LastWriteTime still for hours. Growth alone isn't activity:
/// only a complete, timestamped event can bring an old session back into the window.
fn codex_event_time(path: &Path, len: u64, now: i64) -> Option<i64> {
    let mut file = File::open(path).ok()?;
    let start = len.saturating_sub(PROBE_BYTES);
    file.seek(SeekFrom::Start(start)).ok()?;
    let mut bytes = vec![0; (len - start) as usize];
    file.read_exact(&mut bytes).ok()?;
    let first = if start == 0 { 0 } else { bytes.iter().position(|&b| b == b'\n')? + 1 };
    bytes[first..].split_inclusive(|&b| b == b'\n').rev().take(32).find_map(|line| {
        let record: serde_json::Value = serde_json::from_slice(line.strip_suffix(b"\n")?).ok()?;
        if !matches!(record["type"].as_str()?, "event_msg" | "response_item") {
            return None;
        }
        record["payload"]["type"].as_str()?;
        parse_timestamp_ms(record["timestamp"].as_str()?).filter(|&time| time <= now)
    })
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::{io::Write, time::SystemTime};

    #[test]
    fn cold_probes_are_bounded_and_a_missed_write_is_found_on_the_existing_rescan() {
        let root = std::env::temp_dir().join(format!("fly-island-rollout-probes-{}", std::process::id()));
        let day = root.join("2025/01/01");
        fs::create_dir(&root).unwrap();
        fs::create_dir_all(&day).unwrap();
        let now = parse_timestamp_ms("2026-10-01T12:00:00Z").unwrap();
        let window = 7_200_000;
        let event = b"{\"timestamp\":\"2026-10-01T11:59:59Z\",\"type\":\"event_msg\",\"payload\":{\"type\":\"task_started\"}}\n";
        let old = SystemTime::UNIX_EPOCH + Duration::from_millis((now - window - 60_000) as u64);
        let path = |index| day.join(format!("rollout-{index}.jsonl"));
        let set_time = |index| {
            let file = fs::OpenOptions::new().write(true).open(path(index)).unwrap();
            file.set_modified(old + Duration::from_millis(index as u64)).unwrap();
        };
        // The newest 24 fit on the first scan. #25 stays quiet, the oldest grows silently.
        let quiet = MAX_BACKFILL + 1;
        let total = MAX_PROBES + quiet + 1;
        for index in 0..total {
            fs::write(path(index), event).unwrap();
            set_time(index);
        }
        let mut listing = TreeListing::default();
        let cold = listing.recent(&root, "codex", now, window);
        assert_eq!(cold.len(), MAX_PROBES);
        assert!(!cold.iter().any(|(_, file, _)| file == &path(0)));
        assert!(!cold.iter().any(|(_, file, _)| file == &path(quiet)));
        let mut file = fs::OpenOptions::new().append(true).open(path(0)).unwrap();
        file.write_all(event).unwrap();
        drop(file);
        set_time(0);
        // Arm a new watch *after* writing so no notification can help the scan.
        listing.watch = TreeWatch::new(&root);
        assert!(listing.watch.is_some());
        assert_eq!(listing.recent(&root, "codex", now, window), cold);
        listing.listed_at = Some(Instant::now() - FULL_RESCAN);
        let rescanned = listing.recent(&root, "codex", now, window);
        assert!(rescanned.iter().any(|(_, file, _)| file == &path(0)));
        assert!(rescanned.iter().any(|(_, file, _)| file == &path(quiet)), "quiet #25 was skipped forever");
        assert_eq!(rescanned.len(), MAX_PROBES + MAX_BACKFILL + 1);
        assert_eq!(listing.recent(&root, "codex", now, window), rescanned);
        listing.listed_at = Some(Instant::now() - FULL_RESCAN);
        assert_eq!(listing.recent(&root, "codex", now, window).len(), total);
        drop(listing);
        fs::remove_dir_all(root).unwrap();
    }
}
