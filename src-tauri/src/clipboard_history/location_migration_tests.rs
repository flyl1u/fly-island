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
        let fixture = Self { root, app, target, location, state };
        fixture.save_source();
        fixture
    }

    fn snapshot(&self) -> Vec<u8> {
        serde_json::to_vec(&PersistedClipboardHistory {
            settings: self.state.settings.clone(),
            items: self.state.items.clone(),
        }).unwrap()
    }

    fn save_source(&self) {
        fs::write(&self.location.history_path, self.snapshot()).unwrap();
    }

    fn run(&mut self) -> Result<(), String> {
        migrate_history(&self.app, &self.target, &mut self.location, &mut self.state)
    }

    fn images(&self) -> PathBuf {
        self.target.join(IMAGE_DIRECTORY_NAME)
    }

    fn check_originals(&self) {
        assert_eq!(self.location.directory(), self.app);
        assert_eq!(fs::read(&self.location.history_path).unwrap(), self.snapshot());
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
    f.save_source();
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
    assert_eq!(f.run().unwrap_err(), "clipboard-storage-in-use");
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

fn junction(link: &Path, target: &Path) {
    use std::os::windows::process::CommandExt;
    let output = std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command",
            "New-Item -ItemType Junction -Path $env:LINK_PATH -Target $env:LINK_TARGET -ErrorAction Stop | Out-Null"])
        .env("LINK_PATH", link)
        .env("LINK_TARGET", target)
        .creation_flags(0x08000000)
        .output().unwrap();
    assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stderr));
}

#[test]
fn redirected_target_and_app_data_round_trip_with_the_selected_paths() {
    let mut f = Fixture::new();
    let redirected = f.root.join("redirected");
    fs::create_dir(&redirected).unwrap();
    let alias = f.root.join("profile alias");
    junction(&alias, &redirected);
    let app = alias.join("app");
    junction(&app, &f.app);
    f.app = app;
    f.target = alias.join("storage");
    f.run().unwrap();
    assert_eq!(custom_directory(&f.app).unwrap(), f.target);
    assert_eq!(f.location.directory(), f.target);
    let image = f.state.items[0].image.as_ref().unwrap();
    assert_eq!(Path::new(&image.original_path), f.images().join("a.png"));
    assert_eq!(fs::read(&image.original_path).unwrap(), b"image");
    migrate_history(&f.app, &f.app, &mut f.location, &mut f.state).unwrap();
    assert_eq!(fs::read(f.location.image_dir.join("a.png")).unwrap(), b"image");
    assert_eq!(fs::read(f.location.image_dir.join("a-thumb.png")).unwrap(), b"thumbnail");
    assert!(!f.app.join(POINTER_FILE_NAME).exists());
    assert!(!f.target.join(HISTORY_FILE_NAME).exists());
    fs::remove_dir(&f.app).unwrap();
    fs::remove_dir(alias).unwrap();
}

#[test]
fn a_redirected_image_subfolder_cannot_reuse_and_then_remove_the_source() {
    let mut f = Fixture::new();
    fs::remove_dir(f.images()).unwrap();
    junction(&f.images(), &f.location.image_dir);
    assert!(f.run().is_err());
    f.check_originals();
    assert!(!f.app.join(POINTER_FILE_NAME).exists());
    fs::remove_dir(f.images()).unwrap();
}

#[test]
fn a_shared_pointer_reader_and_a_source_hard_link_allow_migration() {
    let mut f = Fixture::new();
    let other = f.root.join("backup.png");
    fs::hard_link(f.location.image_dir.join("a.png"), &other).unwrap();
    let pointer = f.app.join(POINTER_FILE_NAME);
    fs::write(&pointer, serde_json::to_vec(&Pointer { directory: f.app.to_string_lossy().into_owned() }).unwrap()).unwrap();
    let _reader = File::open(pointer).unwrap();
    f.run().unwrap();
    assert_eq!(fs::read(other).unwrap(), b"image");
    assert_eq!(fs::read(f.images().join("a.png")).unwrap(), b"image");
    assert_eq!(custom_directory(&f.app).unwrap(), f.target);
}

#[test]
fn an_exclusive_pointer_writer_reports_contention_and_rolls_back() {
    let mut f = Fixture::new();
    let pointer = f.app.join(POINTER_FILE_NAME);
    fs::write(&pointer, b"unchanged").unwrap();
    let writer = OpenOptions::new().write(true).share_mode(0).open(&pointer).unwrap();
    assert_eq!(f.run().unwrap_err(), "clipboard-storage-in-use");
    drop(writer);
    assert_eq!(fs::read(pointer).unwrap(), b"unchanged");
    assert!(!f.images().join("a.png").exists());
    assert!(!f.images().join("a-thumb.png").exists());
    f.check_originals();
}

#[test]
fn a_file_in_the_directory_path_is_not_reported_as_an_image_conflict() {
    let mut f = Fixture::new();
    let file = f.root.join("file");
    fs::write(&file, b"keep").unwrap();
    f.target = file.join("nested");
    assert_eq!(f.run().unwrap_err(), "clipboard-path-invalid");
    assert_eq!(fs::read(file).unwrap(), b"keep");
    f.check_originals();
}

#[test]
fn a_locked_image_folder_cannot_be_swapped_during_copy() {
    let f = Fixture::new();
    let guard = open_folder(&f.images()).unwrap();
    let moved = f.root.join("moved");
    assert!(fs::rename(f.images(), &moved).is_err());
    drop(guard);
    fs::rename(f.images(), moved).unwrap();
}

#[test]
fn storage_errors_distinguish_permissions_contention_space_and_paths() {
    for (code, key) in [
        (5, "clipboard-storage-permission"),
        (32, "clipboard-storage-in-use"),
        (33, "clipboard-storage-in-use"),
        (39, "clipboard-storage-full"),
        (112, "clipboard-storage-full"),
        (123, "clipboard-path-invalid"),
        (267, "clipboard-path-invalid"),
    ] {
        assert_eq!(storage_error(io::Error::from_raw_os_error(code)), key);
    }
    let other = io::Error::from_raw_os_error(1117);
    assert_eq!(other.to_string(), storage_error(other));
}

#[test]
fn a_reader_blocking_pointer_removal_preserves_the_custom_store() {
    let mut f = Fixture::new();
    f.run().unwrap();
    let pointer = f.app.join(POINTER_FILE_NAME);
    let reader = OpenOptions::new().read(true).share_mode(FILE_SHARE_READ.0).open(&pointer).unwrap();
    let error = migrate_history(&f.app, &f.app, &mut f.location, &mut f.state).unwrap_err();
    assert_eq!(error, "clipboard-storage-in-use");
    assert_eq!(custom_directory(&f.app).unwrap(), f.target);
    assert_eq!(f.location.directory(), f.target);
    assert_eq!(fs::read(f.images().join("a.png")).unwrap(), b"image");
    assert!(!f.app.join(HISTORY_FILE_NAME).exists());
    assert!(!f.app.join(IMAGE_DIRECTORY_NAME).join("a.png").exists());
    drop(reader);
    migrate_history(&f.app, &f.app, &mut f.location, &mut f.state).unwrap();
    assert!(!pointer.exists());
}

#[test]
fn a_second_history_link_does_not_lose_its_source_images() {
    let mut f = Fixture::new();
    let copy = f.root.join("other.json");
    fs::hard_link(&f.location.history_path, &copy).unwrap();
    assert_eq!(f.run().unwrap_err(), "clipboard-storage-unsafe");
    f.check_originals();
    assert_eq!(fs::read(copy).unwrap(), f.snapshot());
}

#[test]
fn inconsistent_or_unreadable_source_never_switches_or_deletes_either_image() {
    let mut f = Fixture::new();
    let saved = f.snapshot();
    let valid: serde_json::Value = serde_json::from_slice(&saved).unwrap();
    let mut changes = Vec::new();
    for (key, value) in [
        ("note", serde_json::json!("disk only")),
        ("favorite", serde_json::json!(false)),
        ("files", serde_json::json!(["C:/original.png"])),
    ] {
        let mut changed = valid.clone();
        changed["items"][0][key] = value;
        changes.push(serde_json::to_vec(&changed).unwrap());
    }
    let mut extra = valid.clone();
    extra["items"].as_array_mut().unwrap().push(valid["items"][0].clone());
    changes.push(serde_json::to_vec(&extra).unwrap());
    let mut settings = valid.clone();
    settings["settings"]["captureImages"] = serde_json::json!(false);
    changes.push(serde_json::to_vec(&settings).unwrap());
    changes.extend([b"original".to_vec(), vec![0xff], vec![]]);
    for bytes in changes {
        fs::write(&f.location.history_path, &bytes).unwrap();
        assert_eq!(f.run().unwrap_err(), UNSAFE_FILE);
        assert_eq!(f.snapshot(), saved);
        assert_eq!(fs::read(&f.location.history_path).unwrap(), bytes);
        assert_eq!(f.location.directory(), f.app);
        assert_eq!(fs::read(f.location.image_dir.join("a.png")).unwrap(), b"image");
        assert_eq!(fs::read(f.location.image_dir.join("a-thumb.png")).unwrap(), b"thumbnail");
        assert!(!f.app.join(POINTER_FILE_NAME).exists());
        assert!(!f.target.join(HISTORY_FILE_NAME).exists());
        assert!(fs::read_dir(f.images()).unwrap().next().is_none());
    }
    f.save_source();
    f.state.items.clear();
    assert_eq!(f.run().unwrap_err(), UNSAFE_FILE, "fallback state must not erase disk rows");
    assert_eq!(fs::read(&f.location.history_path).unwrap(), saved);
    assert!(f.location.image_dir.join("a.png").exists());
}

#[test]
fn an_interrupted_pointer_write_rolls_back_only_the_new_store() {
    struct FullDisk;
    impl Read for FullDisk {
        fn read(&mut self, _: &mut [u8]) -> io::Result<usize> {
            Err(io::Error::from_raw_os_error(112))
        }
    }
    let mut f = Fixture::new();
    f.run().unwrap();
    let old_location = f.location.directory();
    let old_history = fs::read(&f.location.history_path).unwrap();
    let old_items = f.snapshot();
    let pointer = f.app.join(POINTER_FILE_NAME);
    let old_pointer = fs::read(&pointer).unwrap();
    f.target = f.root.join("second");
    fs::create_dir_all(f.images()).unwrap();
    let reused = f.images().join("a-thumb.png");
    fs::write(&reused, b"thumbnail").unwrap();
    let error = migrate_with_pointer(&f.app, &f.target, &mut f.location, &mut f.state, |app, _, _| {
        let path = app.join(POINTER_FILE_NAME);
        let old = open_source(&path).unwrap();
        replace_pointer(&path, Some(old), (&b"partial"[..]).chain(FullDisk)).map_err(storage_error)
    }).unwrap_err();
    assert_eq!(error, "clipboard-storage-full");
    assert_eq!(fs::read(&pointer).unwrap(), old_pointer);
    assert_eq!(custom_directory(&f.app).unwrap(), old_location);
    assert_eq!(f.location.directory(), old_location);
    assert_eq!(f.snapshot(), old_items);
    assert_eq!(fs::read(&f.location.history_path).unwrap(), old_history);
    assert_eq!(fs::read(f.location.image_dir.join("a.png")).unwrap(), b"image");
    assert_eq!(fs::read(f.location.image_dir.join("a-thumb.png")).unwrap(), b"thumbnail");
    assert!(!f.target.join(HISTORY_FILE_NAME).exists());
    assert!(!f.images().join("a.png").exists());
    assert_eq!(fs::read(reused).unwrap(), b"thumbnail");
    assert!(!pointer.with_extension(format!("json.{}.tmp", std::process::id())).exists());
    f.run().unwrap();
    assert_eq!(custom_directory(&f.app).unwrap(), f.target);
}

#[test]
fn migration_keeps_external_files_and_unknown_fields_without_treating_them_as_owned() {
    let mut f = Fixture::new();
    let managed = f.location.image_dir.join("a.png");
    let unrelated = f.root.join("user.png");
    fs::write(&unrelated, b"private").unwrap();
    let paths = vec![unrelated.to_string_lossy().into_owned(), managed.to_string_lossy().into_owned()];
    f.state.items[0].files = Some(paths.clone());
    let mut source: serde_json::Value = serde_json::from_slice(&f.snapshot()).unwrap();
    source["items"][0]["custom"] = serde_json::json!({"note":"retained"});
    source["settings"].as_object_mut().unwrap().remove("shortcutEnabled");
    fs::write(&f.location.history_path, source.to_string()).unwrap();
    f.run().unwrap();
    let saved: serde_json::Value = serde_json::from_slice(&fs::read(&f.location.history_path).unwrap()).unwrap();
    assert_eq!(saved["items"][0]["custom"], source["items"][0]["custom"]);
    assert_eq!(f.state.items[0].files.as_ref(), Some(&paths));
    assert_eq!(fs::read(unrelated).unwrap(), b"private");
    assert_eq!(fs::read(managed).unwrap(), b"image");
    assert_eq!(fs::read(f.images().join("a.png")).unwrap(), b"image");
}

#[test]
fn source_image_junction_and_pointer_drift_cannot_authorize_deletion() {
    let mut f = Fixture::new();
    let outside = f.root.join("outside");
    fs::rename(&f.location.image_dir, &outside).unwrap();
    junction(&f.location.image_dir, &outside);
    assert!(f.run().is_err());
    f.check_originals();
    fs::remove_dir(&f.location.image_dir).unwrap();
    fs::rename(&outside, &f.location.image_dir).unwrap();
    let pointer = f.app.join(POINTER_FILE_NAME);
    for bytes in [serde_json::to_vec(&Pointer { directory: f.root.to_string_lossy().into_owned() }).unwrap(), b"{bad".to_vec()] {
        fs::write(&pointer, &bytes).unwrap();
        assert_eq!(f.run().unwrap_err(), UNSAFE_FILE);
        assert_eq!(fs::read(&pointer).unwrap(), bytes);
        f.check_originals();
    }
}

#[test]
fn missing_history_is_only_valid_for_an_empty_new_store() {
    let mut f = Fixture::new();
    fs::remove_file(&f.location.history_path).unwrap();
    assert_eq!(f.run().unwrap_err(), UNSAFE_FILE);
    assert_eq!(fs::read(f.location.image_dir.join("a.png")).unwrap(), b"image");
    f.state.items.clear();
    f.run().unwrap();
    assert_eq!(custom_directory(&f.app).unwrap(), f.target);
    assert_eq!(fs::read(f.app.join(IMAGE_DIRECTORY_NAME).join("a.png")).unwrap(), b"image");
}

#[test]
fn an_empty_store_cannot_acquire_new_history_while_the_pointer_is_changing() {
    let mut f = Fixture::new();
    let late_history = f.snapshot();
    fs::remove_file(&f.location.history_path).unwrap();
    f.state.items.clear();
    let error = migrate_with_pointer(&f.app, &f.target, &mut f.location, &mut f.state, |_, current, _| {
        // Another process saving in the gap after the last absence check.
        let write = fs::write(current.join(HISTORY_FILE_NAME), &late_history);
        assert_eq!(write.unwrap_err().raw_os_error(), Some(32));
        Err("simulated pointer failure".into())
    }).unwrap_err();
    assert_eq!(error, "simulated pointer failure");
    assert_eq!(f.location.directory(), f.app);
    assert!(!f.location.history_path.exists());
    assert!(!f.target.join(HISTORY_FILE_NAME).exists());
    assert!(!f.app.join(POINTER_FILE_NAME).exists());
    f.run().unwrap();
    assert!(!f.app.join(HISTORY_FILE_NAME).exists());
    assert_eq!(custom_directory(&f.app).unwrap(), f.target);
}

#[test]
fn changing_the_pointer_during_the_copy_keeps_the_other_store_and_all_sources() {
    let mut f = Fixture::new();
    f.run().unwrap();
    let source = f.location.directory();
    let original = fs::read(&f.location.history_path).unwrap();
    let pointer = f.app.join(POINTER_FILE_NAME);
    let saved_pointer = fs::read(&pointer).unwrap();
    let changed = serde_json::to_vec(&Pointer { directory: f.root.to_string_lossy().into_owned() }).unwrap();
    f.target = f.root.join("second");
    let error = migrate_with_pointer(&f.app, &f.target, &mut f.location, &mut f.state, |app, current, target| {
        assert!(target.unwrap().join(HISTORY_FILE_NAME).exists());
        for path in [current.join(HISTORY_FILE_NAME), current.join(IMAGE_DIRECTORY_NAME).join("a.png")] {
            assert_eq!(fs::write(&path, b"changed").unwrap_err().raw_os_error(), Some(32));
            assert!(fs::remove_file(path).is_err());
        }
        fs::write(&pointer, &changed).unwrap();
        write_pointer(app, current, target)
    }).unwrap_err();
    assert_eq!(error, UNSAFE_FILE);
    assert_eq!(fs::read(&pointer).unwrap(), changed);
    assert_eq!(f.location.directory(), source);
    assert_eq!(fs::read(&f.location.history_path).unwrap(), original);
    assert_eq!(fs::read(f.location.image_dir.join("a.png")).unwrap(), b"image");
    assert_eq!(fs::read(f.location.image_dir.join("a-thumb.png")).unwrap(), b"thumbnail");
    assert!(!f.target.join(HISTORY_FILE_NAME).exists());
    assert!(fs::read_dir(f.images()).unwrap().next().is_none());
    fs::write(pointer, saved_pointer).unwrap();
    f.run().unwrap();
    assert_eq!(custom_directory(&f.app).unwrap(), f.target);
}
