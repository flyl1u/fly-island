//! Recording drafts are private to this installation and each session owns its files.
use std::{
    fs::{self, OpenOptions}, io, os::windows::fs::MetadataExt,
    path::{Path, PathBuf}, sync::Once,
};
use tauri::{AppHandle, Manager};

const FILES: [&str; 3] = ["recording.mp4", "clip.mp4", "clip.gif"];
static CLEANUP: Once = Once::new();

fn root(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_local_data_dir().map(|path| path.join("recording-cache"))
        .map_err(|error| error.to_string())
}

fn plain_dir(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|metadata| metadata.is_dir() && metadata.file_attributes() & 0x400 == 0)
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
    if let Ok(entries) = fs::read_dir(root) {
        for entry in entries.flatten() {
            if entry.file_name().to_str().is_some_and(owned_name) { remove(&entry.path()); }
        }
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
    pub(super) fn clip(&self, gif: bool) -> PathBuf { self.folder.join(FILES[if gif { 2 } else { 1 }]) }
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
