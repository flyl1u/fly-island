use super::{
    enforce_item_limit, image_file_list_is_valid, ClipboardHistoryItem, ClipboardHistoryItemKind,
    MAX_IMAGE_PNG_BYTES,
};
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

fn test_item(id: &str, favorite: bool) -> ClipboardHistoryItem {
    ClipboardHistoryItem {
        id: id.to_string(),
        kind: ClipboardHistoryItemKind::Text,
        hash: format!("hash-{id}"),
        created_at: 0,
        copied_at: 0,
        favorite,
        note: String::new(),
        preview: id.to_string(),
        text: Some(id.to_string()),
        image: None,
        files: None,
    }
}

fn ids(items: &[ClipboardHistoryItem]) -> Vec<&str> {
    items.iter().map(|item| item.id.as_str()).collect()
}

#[test]
fn captured_item_is_kept_when_everything_else_is_favorite() {
    let mut items = vec![test_item("new", false)];
    items.extend((0..5).map(|index| test_item(&format!("fav{index}"), true)));

    let evicted = enforce_item_limit(&mut items, 5, true);

    assert!(evicted.is_empty(), "the new capture must not be evicted: {:?}", ids(&evicted));
    assert_eq!(ids(&items), vec!["new", "fav0", "fav1", "fav2", "fav3", "fav4"]);
}

#[test]
fn next_capture_evicts_the_previous_unfavorited_item_and_stays_bounded() {
    let mut items = vec![test_item("new", false)];
    items.extend((0..5).map(|index| test_item(&format!("fav{index}"), true)));
    assert!(enforce_item_limit(&mut items, 5, true).is_empty());

    items.insert(0, test_item("newer", false));
    let evicted = enforce_item_limit(&mut items, 5, true);

    assert_eq!(ids(&evicted), vec!["new"]);
    assert_eq!(ids(&items), vec!["newer", "fav0", "fav1", "fav2", "fav3", "fav4"]);
}

#[test]
fn lowering_the_limit_keeps_the_previous_behavior() {
    let mut items = vec![test_item("new", false), test_item("old", false)];
    items.extend((0..5).map(|index| test_item(&format!("fav{index}"), true)));
    let evicted = enforce_item_limit(&mut items, 5, false);
    assert_eq!(ids(&evicted), vec!["old", "new"]);

    let mut favorites = (0..6).map(|index| test_item(&format!("fav{index}"), true)).collect::<Vec<_>>();
    let evicted = enforce_item_limit(&mut favorites, 5, false);
    assert_eq!(ids(&evicted), vec!["fav5"]);
    assert_eq!(ids(&favorites), vec!["fav0", "fav1", "fav2", "fav3", "fav4"]);
}

#[test]
fn normal_eviction_still_removes_the_oldest_unfavorited_item() {
    let mut items = vec![
        test_item("newest", false),
        test_item("middle", false),
        test_item("oldest", false),
        test_item("fav0", true),
        test_item("fav1", true),
    ];

    let evicted = enforce_item_limit(&mut items, 3, true);

    assert_eq!(ids(&evicted), vec!["oldest", "middle"]);
    assert_eq!(ids(&items), vec!["newest", "fav0", "fav1"]);
}
