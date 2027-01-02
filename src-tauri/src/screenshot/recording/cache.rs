//! Recording drafts are private to this installation and each session owns its files.
use std::{
    collections::HashSet,
    fs::{self, OpenOptions}, io, os::windows::fs::MetadataExt,
    path::{Path, PathBuf}, sync::Once, time::SystemTime,
};
use tauri::{AppHandle, Manager};

const FILES: [&str; 4] = ["recording.mp4", "clip.mp4", "clip.gif", "clip.apng"];
const STAGED_DIR: &str = "staged";
const MAX_UNSHELVED_STAGED: usize = 8;
static CLEANUP: Once = Once::new();
static STAGED_CLEANUP: Once = Once::new();

fn root(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_local_data_dir().map(|path| path.join("recording-cache"))
        .map_err(|error| error.to_string())
}

pub(crate) fn staged_root(app: &AppHandle) -> Result<PathBuf, String> {
    root(app).map(|path| path.join(STAGED_DIR))
}

fn plain_dir(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|metadata| metadata.is_dir() && metadata.file_attributes() & 0x400 == 0)
}

fn plain_file(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|metadata| metadata.is_file() && metadata.file_attributes() & 0x400 == 0)
}

fn allowed_staged_file(path: &Path) -> bool {
    plain_file(path) && path.extension().and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("mp4") || ext.eq_ignore_ascii_case("gif") || ext.eq_ignore_ascii_case("apng"))
}

fn path_key(path: &Path) -> String {
    path.to_string_lossy().replace('/', "\\").to_lowercase()
}

fn owned_name(name: &str) -> bool {
    name.strip_prefix("session-").is_some_and(|id| id.len() == 16 && id.bytes().all(|c| c.is_ascii_hexdigit()))
}

fn remove(path: &Path) {
    if !plain_dir(path) { return; }
    // Delete only the exact files this recorder creates. Never follow junctions or walk subfolders.
    for file in FILES { let _ = fs::remove_file(path.join(file)); }
    let _ = fs::remove_dir(path);
}

pub(in crate::screenshot) fn cleanup_stale(app: &AppHandle) {
    CLEANUP.call_once(|| clean_cache(app));
}

fn clean_cache(app: &AppHandle) {
    let Ok(root) = root(app) else { return };
    if !plain_dir(&root) { return; }
    if let Ok(entries) = fs::read_dir(&root) {
        for entry in entries.flatten() {
            if entry.file_name().to_str().is_some_and(owned_name) { remove(&entry.path()); }
        }
    }
    cleanup_staged_orphans(app);
}

/// Cleans staged recordings not referenced by the file shelf, clipboard history, or live clipboard.
/// Waits until both the file shelf and clipboard history have loaded so live references survive.
pub(crate) fn cleanup_staged_orphans(app: &AppHandle) {
    let Some(retained) = retained_staged_keys() else { return };
    let Ok(staged_dir) = staged_root(app) else { return };
    STAGED_CLEANUP.call_once(|| {
        prune_unshelved_staged_in(&staged_dir, &retained, None, 0);
    });
}

fn current_clipboard_file_keys() -> Option<HashSet<String>> {
    let _clipboard = clipboard_win::Clipboard::new_attempts(3).ok()?;
    let mut paths = Vec::new();
    match clipboard_win::raw::get_file_list(&mut paths) {
        Ok(_) => Some(paths.iter().map(|path| path_key(Path::new(path))).collect()),
        Err(_) => {
            if clipboard_win::is_format_avail(clipboard_win::formats::CF_HDROP) {
                None
            } else {
                Some(HashSet::new())
            }
        }
    }
}

fn retained_staged_keys() -> Option<HashSet<String>> {
    let mut keys = crate::file_shelf::referenced_path_keys()?;
    keys.extend(crate::clipboard_history::referenced_path_keys()?);
    keys.extend(current_clipboard_file_keys()?);
    Some(keys)
}

pub(crate) fn remove_staged_if_unreferenced(app: &AppHandle, path: &Path) {
    let Ok(staged_dir) = staged_root(app) else { return };
    remove_staged_if_unreferenced_dir(&staged_dir, path);
}

pub(crate) fn remove_staged_if_unreferenced_dir(staged_dir: &Path, path: &Path) {
    if !allowed_staged_file(path) { return; }
    let Some(retained) = retained_staged_keys() else { return };
    remove_staged_if_unreferenced_in(staged_dir, path, &retained);
}

fn remove_staged_if_unreferenced_in(staged_dir: &Path, path: &Path, retained: &HashSet<String>) {
    if retained.contains(&path_key(path)) { return; }
    remove_staged_in(staged_dir, path);
}

pub(crate) fn remove_staged_in(staged_dir: &Path, path: &Path) {
    if !plain_dir(staged_dir) || !allowed_staged_file(path) { return; }
    let (Ok(expected), Some(parent)) = (fs::canonicalize(staged_dir), path.parent()) else { return };
    if fs::canonicalize(parent).is_ok_and(|actual| actual == expected) {
        let _ = fs::remove_file(path);
    }
}

fn sanitize_stem(name: &str) -> String {
    let clean: String = name.chars().filter(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-')).collect();
    if clean.is_empty() { "FlyIsland_recording".to_string() } else { clean }
}

pub(super) fn stage_file(app: &AppHandle, source: &Path, suggested_name: &str, extension: &str) -> Result<PathBuf, String> {
    cleanup_stale(app);
    let root = root(app)?;
    fs::create_dir_all(&root).map_err(|error| format!("Cannot create recording cache: {error}"))?;
    if !plain_dir(&root) { return Err("The recording cache must be a local directory.".into()); }
    stage_file_in(&root.join(STAGED_DIR), source, suggested_name, extension)
}

fn stage_file_in(staged_dir: &Path, source: &Path, suggested_name: &str, extension: &str) -> Result<PathBuf, String> {
    if !matches!(extension, "mp4" | "gif" | "apng") {
        return Err("Unsupported staged recording format.".into());
    }
    fs::create_dir_all(staged_dir).map_err(|error| format!("Cannot create staged recording cache: {error}"))?;
    if !plain_dir(staged_dir) { return Err("The staged recording cache must be a local directory.".into()); }
    let stem = sanitize_stem(suggested_name);
    for attempt in 1u32..=100 {
        let file_name = match attempt {
            1 => format!("{stem}.{extension}"),
            2..=99 => format!("{stem}_{attempt}.{extension}"),
            _ => format!("{stem}_{:08x}.{extension}", random()? as u32),
        };
        let target = staged_dir.join(file_name);
        match fs::hard_link(source, &target) {
            Ok(()) => return Ok(target),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(_) => {
                if target.exists() { continue; }
                commit_file(source, &target)?;
                return Ok(target);
            }
        }
    }
    Err("Could not allocate a temporary file name for the copied recording.".into())
}

pub(super) fn prune_unshelved_staged(app: &AppHandle, keep: &Path) {
    let Ok(staged_dir) = staged_root(app) else { return };
    let Some(retained) = retained_staged_keys() else { return };
    prune_unshelved_staged_in(&staged_dir, &retained, Some(keep), MAX_UNSHELVED_STAGED);
}

fn prune_unshelved_staged_in(staged_dir: &Path, referenced: &HashSet<String>, keep: Option<&Path>, max_unshelved: usize) {
    if !plain_dir(staged_dir) { return; }
    let keep_key = keep.map(path_key);
    let Ok(entries) = fs::read_dir(staged_dir) else { return };
    let mut unshelved: Vec<(PathBuf, SystemTime)> = entries.flatten().filter_map(|entry| {
        let path = entry.path();
        if !allowed_staged_file(&path) { return None; }
        let key = path_key(&path);
        if referenced.contains(&key) || keep_key.as_deref() == Some(key.as_str()) { return None; }
        let modified = entry.metadata().ok().and_then(|meta| meta.modified().ok()).unwrap_or(SystemTime::UNIX_EPOCH);
        Some((path, modified))
    }).collect();
    unshelved.sort_by_key(|entry| std::cmp::Reverse(entry.1));
    for (path, _) in unshelved.into_iter().skip(max_unshelved) {
        let _ = fs::remove_file(path);
    }
}

pub(super) struct Draft { folder: PathBuf }

impl Draft {
    pub(super) fn new(app: &AppHandle) -> Result<Self, String> {
        cleanup_stale(app);
        let root = root(app)?;
        fs::create_dir_all(&root).map_err(|error| format!("Cannot create recording cache: {error}"))?;
        if !plain_dir(&root) { return Err("The recording cache must be a local directory.".into()); }
        let folder = root.join(format!("session-{:016x}", random()?));
        fs::create_dir(&folder).map_err(|error| format!("Cannot create recording session: {error}"))?;
        Ok(Self { folder })
    }

    pub(super) fn folder(&self) -> &Path { &self.folder }
    pub(super) fn video(&self) -> PathBuf { self.folder.join(FILES[0]) }
    pub(super) fn clip(&self, animation: Option<&str>) -> PathBuf {
        self.folder.join(match animation { Some("apng") => FILES[3], Some(_) => FILES[2], None => FILES[1] })
    }
}

impl Drop for Draft {
    fn drop(&mut self) { remove(&self.folder); }
}

fn random() -> Result<u64, String> { getrandom::u64().map_err(|error| error.to_string()) }

pub(super) fn commit_file(source: &Path, target: &Path) -> Result<(), String> {
    let parent = target.parent().ok_or("The save folder is unavailable.")?;
    let path = parent.join(format!(".fly-island-save-{:016x}.tmp", random()?));
    let result = (|| {
        let mut from = fs::File::open(source)?;
        let mut to = OpenOptions::new().write(true).create_new(true).open(&path)?;
        let temporary = Staging(path);
        io::copy(&mut from, &mut to)?;
        to.sync_all()?;
        drop(to);
        fs::rename(&temporary.0, target)
    })();
    result.map_err(|error| format!("Could not save the recording: {error}"))
}

struct Staging(PathBuf);
impl Drop for Staging {
    fn drop(&mut self) { let _ = fs::remove_file(&self.0); }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_root(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("fly-island-rec-cache-{tag}-{:08x}", random().unwrap() as u32));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn stage_file_links_independently_and_deduplicates_names() {
        let root = temp_root("stage");
        let staged = root.join("staged");
        let src = root.join("recording.mp4");
        fs::write(&src, b"video-bytes").unwrap();

        let first = stage_file_in(&staged, &src, "FlyIsland_2026-12-06", "mp4").unwrap();
        let second = stage_file_in(&staged, &src, "FlyIsland_2026-12-06", "mp4").unwrap();
        assert_eq!(first.file_name().unwrap(), "FlyIsland_2026-12-06.mp4");
        assert_eq!(second.file_name().unwrap(), "FlyIsland_2026-12-06_2.mp4");

        // Deleting the draft source must not break the staged file.
        fs::remove_file(&src).unwrap();
        assert_eq!(fs::read(&first).unwrap(), b"video-bytes");
        assert_eq!(fs::read(&second).unwrap(), b"video-bytes");
        assert!(stage_file_in(&staged, &first, "bad", "exe").is_err());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn remove_staged_only_deletes_media_directly_inside_staged_dir() {
        let root = temp_root("remove");
        let staged = root.join("staged");
        fs::create_dir_all(&staged).unwrap();
        let inside_mp4 = staged.join("clip.mp4");
        let inside_txt = staged.join("note.txt");
        let outside_mp4 = root.join("user.mp4");
        fs::write(&inside_mp4, b"a").unwrap();
        fs::write(&inside_txt, b"b").unwrap();
        fs::write(&outside_mp4, b"c").unwrap();

        remove_staged_in(&staged, &inside_mp4);
        remove_staged_in(&staged, &inside_txt);
        remove_staged_in(&staged, &outside_mp4);

        assert!(!inside_mp4.exists());
        assert!(inside_txt.exists());
        assert!(outside_mp4.exists());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn prune_unshelved_keeps_referenced_and_current_files() {
        let root = temp_root("prune");
        let staged = root.join("staged");
        fs::create_dir_all(&staged).unwrap();
        let shelved = staged.join("shelved.mp4");
        let current = staged.join("current.gif");
        let orphan = staged.join("orphan.mp4");
        fs::write(&shelved, b"1").unwrap();
        fs::write(&current, b"2").unwrap();
        fs::write(&orphan, b"3").unwrap();

        let referenced = HashSet::from([path_key(&shelved)]);
        prune_unshelved_staged_in(&staged, &referenced, Some(&current), 0);

        assert!(shelved.exists());
        assert!(current.exists());
        assert!(!orphan.exists());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn removing_from_one_holder_preserves_staged_file_while_other_holder_retains_it() {
        let root = temp_root("retained");
        let staged = root.join("staged");
        fs::create_dir_all(&staged).unwrap();
        let video = staged.join("clip.mp4");
        fs::write(&video, b"video").unwrap();

        let retained = HashSet::from([path_key(&video)]);
        remove_staged_if_unreferenced_in(&staged, &video, &retained);
        assert!(video.exists());

        remove_staged_if_unreferenced_in(&staged, &video, &HashSet::new());
        assert!(!video.exists());

        let _ = fs::remove_dir_all(&root);
    }
}
