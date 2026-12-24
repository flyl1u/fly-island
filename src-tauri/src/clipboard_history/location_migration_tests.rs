use super::*;
use crate::clipboard_history::{ClipboardHistoryImage, ClipboardHistoryItem, ClipboardHistoryItemKind};
use std::{os::windows::fs::symlink_file, time::{SystemTime, UNIX_EPOCH}};

struct Fixture {
    root: PathBuf,
    app: PathBuf,
    target: PathBuf,
    location: StorageLocation,
    state: ClipboardHistoryState,
}

impl Fixture {
    fn new() -> Self {
        let suffix = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let root = std::env::temp_dir().join(format!("clipboard-move-{}-{suffix}", std::process::id()));
        let app = root.join("app");
        let target = root.join("target");
        let location = StorageLocation::in_dir(&app);
        fs::create_dir_all(&location.image_dir).unwrap();
        fs::create_dir_all(target.join(IMAGE_DIRECTORY_NAME)).unwrap();
        fs::write(&location.history_path, b"original").unwrap();
        let original = location.image_dir.join("a.png");
        let thumbnail = location.image_dir.join("a-thumb.png");
        fs::write(&original, b"image").unwrap();
        fs::write(&thumbnail, b"thumbnail").unwrap();
        let item = ClipboardHistoryItem {
            id: "id".into(), kind: ClipboardHistoryItemKind::Image, hash: "a".into(),
            created_at: 0, copied_at: 0, favorite: true, note: "note".into(), preview: String::new(),
            text: None, files: None,
            image: Some(ClipboardHistoryImage {
                width: 1, height: 1, byte_size: 5, thumbnail_data_url: None,
                original_path: original.to_string_lossy().into_owned(),
                thumbnail_path: thumbnail.to_string_lossy().into_owned(),
            }),
        };
        let state = ClipboardHistoryState {
            settings: Default::default(), items: vec![item], last_capture_hash: None,
        };
        Self { root, app, target, location, state }
    }

    fn run(&mut self) -> Result<(), String> {
        migrate_history(&self.app, &self.target, &mut self.location, &mut self.state)
    }

    fn images(&self) -> PathBuf {
        self.target.join(IMAGE_DIRECTORY_NAME)
    }

    fn check_originals(&self) {
        assert_eq!(self.location.directory(), self.app);
        assert_eq!(fs::read(&self.location.history_path).unwrap(), b"original");
        let image = self.state.items[0].image.as_ref().unwrap();
        assert_eq!(Path::new(&image.original_path), self.location.image_dir.join("a.png"));
        assert_eq!(fs::read(&image.original_path).unwrap(), b"image");
        assert_eq!(fs::read(&image.thumbnail_path).unwrap(), b"thumbnail");
        assert!(!self.target.join(HISTORY_FILE_NAME).exists());
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

#[test]
fn matching_image_is_reused_and_history_round_trips() {
    let mut f = Fixture::new();
    let duplicate = f.images().join("a.png");
    fs::write(&duplicate, b"image").unwrap();
    // Prevent overwrites even if the copy has precisely the same bytes.
    let reader = OpenOptions::new().read(true).share_mode(FILE_SHARE_READ.0).open(&duplicate).unwrap();
    f.run().unwrap();
    let saved: PersistedClipboardHistory = serde_json::from_slice(&fs::read(&f.location.history_path).unwrap()).unwrap();
    assert_eq!(saved.items.len(), 1);
    assert!(saved.items[0].favorite);
    assert_eq!(saved.items[0].note, "note");
    assert_eq!(Path::new(&saved.items[0].image.as_ref().unwrap().original_path), duplicate);
    assert_eq!(fs::read(f.images().join("a-thumb.png")).unwrap(), b"thumbnail");
    assert_eq!(custom_directory(&f.app).as_ref(), Some(&f.target));
    assert!(!f.app.join(HISTORY_FILE_NAME).exists());
    drop(reader);
    migrate_history(&f.app, &f.app, &mut f.location, &mut f.state).unwrap();
    assert_eq!(fs::read(f.location.image_dir.join("a.png")).unwrap(), b"image");
    assert!(!f.app.join(POINTER_FILE_NAME).exists());
    assert!(!f.target.join(HISTORY_FILE_NAME).exists());
}

#[test]
fn same_length_collision_after_a_copy_preserves_both_sides() {
    let mut f = Fixture::new();
    let collision = f.images().join("a-thumb.png");
    fs::write(&collision, b"thumbnaiL").unwrap();
    let error = f.run().unwrap_err();
    assert_eq!(error, "clipboard-images-unavailable");
    assert_eq!(fs::read(collision).unwrap(), b"thumbnaiL");
    assert!(!f.images().join("a.png").exists());
    f.check_originals();
}

#[test]
fn pointer_failure_keeps_the_reused_file_and_rolls_back_only_new_files() {
    let mut f = Fixture::new();
    let duplicate = f.images().join("a.png");
    fs::write(&duplicate, b"image").unwrap();
    fs::create_dir(f.app.join(POINTER_FILE_NAME)).unwrap();
    assert!(f.run().is_err());
    assert_eq!(fs::read(duplicate).unwrap(), b"image");
    assert!(!f.images().join("a-thumb.png").exists());
    f.check_originals();
}

#[test]
fn a_linked_pointer_cannot_overwrite_an_unrelated_file() {
    let mut f = Fixture::new();
    let unrelated = f.root.join("keep.json");
    fs::write(&unrelated, b"private").unwrap();
    fs::hard_link(&unrelated, f.app.join(POINTER_FILE_NAME)).unwrap();
    assert!(f.run().is_err());
    assert_eq!(fs::read(unrelated).unwrap(), b"private");
    assert!(!f.images().join("a.png").exists());
    assert!(!f.images().join("a-thumb.png").exists());
    f.check_originals();
}

#[test]
fn repeated_references_are_copied_once_and_both_rows_survive() {
    let mut f = Fixture::new();
    let mut second = f.state.items[0].clone();
    second.id = "second".into();
    f.state.items.push(second);
    f.run().unwrap();
    assert_eq!(f.state.items.len(), 2);
    for item in &f.state.items {
        let image = item.image.as_ref().unwrap();
        assert_eq!(fs::read(&image.original_path).unwrap(), b"image");
        assert_eq!(fs::read(&image.thumbnail_path).unwrap(), b"thumbnail");
    }
}

#[test]
fn a_late_history_conflict_cannot_replace_a_staged_or_reused_image() {
    let f = Fixture::new();
    let original = f.images().join("a.png");
    let copied = f.images().join("a-thumb.png");
    let late = f.target.join(HISTORY_FILE_NAME);
    fs::write(&original, b"image").unwrap();
    let _folders = lock_folders(&f.images()).unwrap();
    let mut pending = PendingCopies::default();
    ensure_history_absent(&late).unwrap();
    for path in [&original, &copied] {
        let source = open_source(&f.location.image_dir.join(path.file_name().unwrap())).unwrap();
        pending.copy_image(&source, path).unwrap();
        assert!(fs::write(path, b"replacement").is_err());
        assert!(fs::rename(path, f.root.join("replaced.png")).is_err());
        assert!(fs::remove_file(path).is_err());
    }
    fs::write(&late, b"late").unwrap();
    assert!(write_new_file(&late, &b"new"[..]).is_err());
    drop(pending);
    assert_eq!(fs::read(original).unwrap(), b"image");
    assert!(!copied.exists());
    assert_eq!(fs::read(late).unwrap(), b"late");
}

#[test]
fn a_writer_or_another_hard_link_prevents_reuse() {
    let mut f = Fixture::new();
    let image = f.images().join("a.png");
    fs::write(&image, b"image").unwrap();
    let writer = OpenOptions::new().write(true).open(&image).unwrap();
    assert!(f.run().is_err());
    f.check_originals();
    drop(writer);
    let other = f.root.join("other.png");
    fs::hard_link(&image, &other).unwrap();
    assert!(f.run().is_err());
    f.check_originals();
    assert_eq!(fs::read(other).unwrap(), b"image");
}

#[test]
fn a_symbolic_link_is_never_adopted_even_when_the_bytes_match() {
    let mut f = Fixture::new();
    let other = f.root.join("outside.png");
    let link = f.images().join("a.png");
    fs::write(&other, b"image").unwrap();
    if let Err(error) = symlink_file(&other, &link) {
        // Windows without Developer Mode may require SeCreateSymbolicLinkPrivilege.
        assert_eq!(error.raw_os_error(), Some(1314));
        eprintln!("symlink fixture unavailable: {error}");
        return;
    }
    assert!(f.run().is_err());
    assert!(fs::symlink_metadata(&link).unwrap().is_symlink());
    assert_eq!(fs::read(&other).unwrap(), b"image");
    f.check_originals();
}

#[test]
fn compare_checks_the_tail_after_multiple_chunks() {
    let mut f = Fixture::new();
    let mut bytes = vec![1; 20_000];
    fs::write(f.location.image_dir.join("a.png"), &bytes).unwrap();
    bytes[19_999] = 2;
    let collision = f.images().join("a.png");
    fs::write(&collision, &bytes).unwrap();
    assert!(f.run().is_err());
    assert_eq!(fs::read(collision).unwrap(), bytes);
    assert_eq!(f.location.directory(), f.app);
    assert!(f.location.history_path.exists());
}
