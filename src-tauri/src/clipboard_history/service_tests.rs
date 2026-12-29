use super::{image_file_list_is_valid, MAX_IMAGE_PNG_BYTES};
use std::{fs, path::PathBuf, time::{SystemTime, UNIX_EPOCH}};

fn test_directory() -> PathBuf {
    let suffix = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("system clock must be after the epoch")
        .as_nanos();
    std::env::temp_dir().join(format!("fly-clipboard-files-{}-{suffix}", std::process::id()))
}

#[test]
fn image_file_lists_require_only_bounded_existing_image_files() {
    let directory = test_directory();
    fs::create_dir_all(&directory).expect("test directory should be created");
    let png = directory.join("one.PNG");
    let text = directory.join("notes.txt");
    let image_paths: Vec<String> = ["png", "jpg", "jpeg", "gif", "webp", "bmp"]
        .iter()
        .enumerate()
        .map(|(index, extension)| directory.join(format!("image-{index}.{extension}")))
        .map(|path| {
            fs::write(&path, b"image").expect("test image should be written");
            path.to_string_lossy().into_owned()
        })
        .collect();
    fs::write(&png, b"png").expect("test image should be written");
    fs::write(&text, b"text").expect("test text should be written");

    for path in &image_paths {
        assert!(image_file_list_is_valid(std::slice::from_ref(path)));
    }
    assert!(!image_file_list_is_valid(&image_paths));
    assert!(!image_file_list_is_valid(&[
        png.to_string_lossy().into_owned(),
        text.to_string_lossy().into_owned(),
    ]));
    assert!(!image_file_list_is_valid(&[
        directory.join("missing.png").to_string_lossy().into_owned(),
    ]));
    assert!(!image_file_list_is_valid(&[]));

    let oversized = directory.join("oversized.webp");
    let file = fs::File::create(&oversized).expect("oversized test file should be created");
    file.set_len(MAX_IMAGE_PNG_BYTES as u64 + 1)
        .expect("oversized test file should be extended");
    assert!(!image_file_list_is_valid(&[
        oversized.to_string_lossy().into_owned(),
    ]));

    fs::remove_dir_all(directory).expect("test directory should be removed");
}

#[test]
fn a_failed_history_save_restores_order_timestamps_and_evicted_images() {
    use super::{persist_with_limit, promote_item, ClipboardHistoryItem, ClipboardHistoryState, PendingCopies};
    let dir = test_directory();
    fs::create_dir_all(&dir).unwrap();
    let original = dir.join("old.png");
    fs::write(&original, b"old").unwrap();
    let row = |id: usize, favorite: bool| -> ClipboardHistoryItem {
        serde_json::from_value(serde_json::json!({
            "id":id.to_string(), "kind":"image", "hash":id.to_string(),
            "createdAt":1, "copiedAt":2, "favorite":favorite, "preview":"image",
            "image":{"width":1,"height":1,"byteSize":3,"originalPath":original,"thumbnailPath":original}
        })).unwrap()
    };
    let mut state = ClipboardHistoryState {
        settings: Default::default(),
        items: vec![row(0, false), row(1, true), row(2, false), row(3, true)],
        last_capture_hash: None,
    };
    state.settings.max_items = 2;
    let before = state.items.clone();
    let saved = dir.join("history.json");
    fs::write(&saved, b"original").unwrap();
    let busy = saved.with_extension(format!("json.{}.tmp", std::process::id()));
    fs::write(&busy, b"other process").unwrap();
    let mut pending = PendingCopies::default();
    let new = dir.join("new.png");
    pending.stage_capture(b"new", &new).unwrap();
    pending.stage_capture(b"old", &original).unwrap();
    let error = persist_with_limit(&mut state, |next| {
        assert_eq!(next.items, vec![row(1, true), row(3, true)]);
        super::write_history_file(&saved, "updated").map_err(|error| error.to_string())
    });
    assert!(error.is_err());
    drop(pending);
    assert!(!new.exists());
    assert_eq!(fs::read(&original).unwrap(), b"old");
    assert_eq!(fs::read(&busy).unwrap(), b"other process");
    assert_eq!(fs::read(&saved).unwrap(), b"original");
    assert_eq!(state.items, before);
    assert!(promote_item(&mut state, 2, 42, |_| Err("full".into())).is_err());
    assert_eq!(state.items, before);
    fs::remove_file(busy).unwrap();
    let removed = persist_with_limit(&mut state, |_| {
        super::write_history_file(&saved, "updated").map_err(|error| error.to_string())
    }).unwrap();
    assert_eq!(fs::read(&saved).unwrap(), b"updated");
    assert_eq!(state.items, vec![row(1, true), row(3, true)]);
    assert_eq!(removed, vec![row(2, false), row(0, false)]);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn conflicting_thumbnail_does_not_leave_a_partial_capture_or_overwrite_user_data() {
    use super::PendingCopies;
    let dir = test_directory();
    fs::create_dir_all(&dir).unwrap();
    let original = dir.join("image.png");
    let thumbnail = dir.join("image-thumb.png");
    fs::write(&thumbnail, b"private").unwrap();
    let mut pending = PendingCopies::default();
    pending.stage_capture(b"image", &original).unwrap();
    assert!(pending.stage_capture(b"updated", &thumbnail).is_err());
    drop(pending);
    assert!(!original.exists());
    assert_eq!(fs::read(thumbnail).unwrap(), b"private");
    fs::remove_dir_all(dir).unwrap();
}
