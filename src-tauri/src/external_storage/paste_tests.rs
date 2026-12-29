use super::*;

fn scratch(tag: &str) -> PathBuf {
    let root = std::env::temp_dir().join(format!("fly-island-paste-{tag}-{}", getrandom::u64().unwrap()));
    fs::create_dir(&root).unwrap();
    root
}

#[test]
fn duplicate_names_gain_the_copy_suffix() {
    let root = scratch("names");
    fs::write(root.join("report.pdf"), b"x").unwrap();
    fs::write(root.join("report_副本.pdf"), b"x").unwrap();
    fs::create_dir_all(root.join("photos")).unwrap();

    let name = OsString::from("report.pdf");
    assert_eq!(
        unique_target(&root, &name, "_副本").unwrap(),
        root.join("report_副本2.pdf")
    );
    let photos = OsString::from("photos");
    assert_eq!(unique_target(&root, &photos, "_副本").unwrap(), root.join("photos_副本"));
    let fresh = OsString::from("fresh.txt");
    assert_eq!(unique_target(&root, &fresh, "_副本").unwrap(), root.join("fresh.txt"));
    // An empty suffix still has to produce a different name.
    assert_eq!(unique_target(&root, &name, "").unwrap(), root.join("report_copy.pdf"));
    let _ = fs::remove_dir_all(&root);
}

/// A suffix that cannot form a file name must not silently fall back to
/// overwriting the original.
#[test]
fn an_illegal_suffix_is_replaced_and_never_overwrites() {
    let root = scratch("suffix");
    fs::write(root.join("a.txt"), b"x").unwrap();
    assert_eq!(checked_suffix("a/b"), FALLBACK_SUFFIX);
    assert_eq!(checked_suffix(".."), FALLBACK_SUFFIX);
    assert_eq!(checked_suffix("副本"), "副本");
    // An unchecked suffix that cannot form a name is an error, never a
    // fallback to the original path (which would overwrite it).
    assert!(unique_target(&root, OsStr::new("a.txt"), "/").is_err());
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn paste_ticket_is_short_lived_and_single_use() {
    let start = Instant::now();
    let ticket = || Some(Ticket { id: "token".into(), fingerprint: "digest".into(), issued: start });
    let mut slot = ticket();
    assert!(consume(&mut slot, "wrong", start).is_err());
    assert_eq!(consume(&mut slot, "token", start).unwrap(), "digest");
    assert!(consume(&mut slot, "token", start).is_err());
    assert!(consume(&mut ticket(), "token", start + Duration::from_secs(121)).is_err());
}

#[test]
fn safe_directory_copy_and_partial_retry_never_remove_the_only_a() {
    let root = scratch("partial");
    let from = root.join("docs");
    let folder = root.join("dest");
    fs::create_dir(&folder).unwrap();
    fs::create_dir(&from).unwrap();
    fs::write(from.join("A"), b"only A").unwrap();
    fs::write(from.join("B"), b"held").unwrap();
    let run = || inspect_sources(&folder, vec![from.clone()], false, 1).unwrap();
    let first = run();
    let to = folder.join("docs");
    let mut row = outcome_row();
    {
        let parent = Pinned::open(&folder, first.folder, false).unwrap();
        transfer(&first.items[0], &parent, &to, None, false, &mut row).unwrap();
    }
    // Recreate the legacy interruption after deleting A, before deleting B.
    fs::remove_file(from.join("A")).unwrap();
    let retry = run();
    assert!(!retry.items[0].can_replace());
    {
        let parent = Pinned::open(&folder, retry.folder, false).unwrap();
        let item = &retry.items[0];
        assert!(transfer(item, &parent, &to, item.target, false, &mut row).is_err());
    }
    assert_eq!(fs::read(to.join("A")).unwrap(), b"only A");
    assert_eq!(fs::read(from.join("B")).unwrap(), b"held");
    assert_eq!(fs::read(to.join("B")).unwrap(), b"held");
    fs::remove_dir_all(root).unwrap();
}

fn outcome_row() -> ItemResult {
    ItemResult {
        source: String::new(), target: String::new(), status: "check",
        backup: None, staging: None, error: None,
    }
}

#[test]
fn handle_publication_keeps_original_and_refuses_competing_writer() {
    let root = scratch("publish");
    let folder = root.join("dest");
    fs::create_dir(&folder).unwrap();
    let from = root.join("note");
    let to = folder.join("note");
    fs::write(&from, b"new").unwrap();
    fs::write(&to, b"original").unwrap();
    let input = inspect_sources(&folder, vec![from.clone()], false, 1).unwrap();
    let item = &input.items[0];
    let mut row = outcome_row();
    {
        let parent = Pinned::open(&folder, input.folder, false).unwrap();
        assert!(transfer(item, &parent, &to, None, false, &mut row).is_err());
        assert_eq!(fs::read(&to).unwrap(), b"original");
        transfer(item, &parent, &to, item.target, false, &mut row).unwrap();
    }
    assert_eq!(fs::read(&to).unwrap(), b"new");
    assert_eq!(fs::read(&from).unwrap(), b"new");
    assert_eq!(fs::read(row.backup.unwrap()).unwrap(), b"original");
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn changed_descendant_invalidates_a_preflight() {
    let root = scratch("changed");
    let folder = root.join("dest");
    let from = root.join("dir");
    fs::create_dir(&folder).unwrap();
    fs::create_dir(&from).unwrap();
    fs::write(from.join("child"), b"old").unwrap();
    let snapshot = || inspect_sources(&folder, vec![from.clone()], false, 1).unwrap();
    let first = snapshot().plan_id("mount", &folder, "_copy").unwrap();
    fs::write(from.join("child"), b"edited").unwrap();
    assert!(snapshot().verify_plan(&first, "mount", &folder, "_copy").is_err());
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn preflight_rejects_changed_sources_targets_intent_clipboard_and_destination() {
    let root = scratch("plan");
    let destination = root.join("destination");
    fs::create_dir(&destination).unwrap();
    let source = root.join("note");
    let target = destination.join("note");
    fs::write(&source, b"source").unwrap();
    fs::write(&target, b"target").unwrap();
    let inputs = |cut, sequence| inspect_sources(&destination, vec![source.clone()], cut, sequence).unwrap();
    let input = inputs(false, 1);
    let token = input.plan_id("device", &destination, "_copy").unwrap();
    let verify = |value: PasteInput| value.verify_plan(&token, "device", &destination, "_copy");
    assert!(verify(inputs(false, 1)).is_ok());
    assert!(verify(inputs(true, 1)).is_err());
    assert!(verify(inputs(false, 2)).is_err());
    assert!(input.verify_plan(&token, "other", &destination, "_copy").is_err());
    assert!(input.verify_plan(&token, "device", &root, "_copy").is_err());
    assert!(input.verify_plan(&token, "device", &destination, "_other").is_err());
    fs::write(&target, b"changed target").unwrap();
    assert!(verify(inputs(false, 1)).is_err());
    let next = inputs(false, 1).plan_id("device", &destination, "_copy").unwrap();
    fs::write(&source, b"changed source").unwrap();
    assert!(inputs(false, 1).verify_plan(&next, "device", &destination, "_copy").is_err());
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn mixed_types_and_changed_mount_never_enter_publication() {
    let root = scratch("types");
    let dest = root.join("dest");
    fs::create_dir(&dest).unwrap();
    let doc = root.join("doc");
    let folder = root.join("folder");
    fs::write(&doc, b"file").unwrap();
    fs::create_dir(&folder).unwrap();
    fs::create_dir(dest.join("doc")).unwrap();
    fs::write(dest.join("doc/only"), b"only copy").unwrap();
    fs::write(dest.join("folder"), b"other").unwrap();
    let mut input = inspect_sources(&dest, vec![doc, folder], false, 1).unwrap();
    {
        let parent = Pinned::open(&dest, input.folder, false).unwrap();
        for item in &mut input.items {
            assert!(!item.can_replace());
            let mut row = outcome_row();
            assert!(transfer(item, &parent, &dest.join(&item.name), item.target, false, &mut row).is_err());
            item.mount = "old-mount".into();
            assert!(transfer(item, &parent, &dest.join("new"), None, false, &mut row).is_err());
            assert!(row.staging.is_none() && row.backup.is_none());
        }
    }
    assert_eq!(fs::read(dest.join("doc/only")).unwrap(), b"only copy");
    assert_eq!(fs::read(dest.join("folder")).unwrap(), b"other");
    assert!(!dest.join("new").exists());
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn relative_publication_move_and_restore_allow_directory_writes_but_exclude_file_writers() {
    use std::os::windows::fs::OpenOptionsExt;
    use windows::Win32::Storage::FileSystem::{FILE_ADD_FILE, FILE_FLAG_BACKUP_SEMANTICS};
    let root = scratch("sharing");
    let from = root.join("source");
    let folder = root.join("folder");
    fs::create_dir(&folder).unwrap();
    fs::write(&from, b"source").unwrap();
    {
        let parent = Pinned::open(&folder, file_stamp(&folder).unwrap(), false).unwrap();
        let concurrent = |path: &Path| fs::OpenOptions::new()
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0).access_mode(FILE_ADD_FILE.0).open(path);
        concurrent(&folder).unwrap();
        let child = parent.create(OsStr::new("subfolder"), true).unwrap();
        concurrent(&folder.join("subfolder")).unwrap();
        child.verify(&folder.join("subfolder")).unwrap();
        let source = Pinned::open(&from, file_stamp(&from).unwrap(), true).unwrap();
        assert!(fs::OpenOptions::new().write(true).open(&from).is_err());
        source.rename(&parent, OsStr::new("note")).unwrap();
        source.verify(&folder.join("note")).unwrap();
        source.rename(&parent, OsStr::new("saved")).unwrap();
        let staged = parent.create(OsStr::new("staged"), false).unwrap();
        assert!(fs::OpenOptions::new().write(true).open(folder.join("staged")).is_err());
        assert!(staged.rename(&parent, OsStr::new("saved")).is_err());
        source.rename(&parent, OsStr::new("note")).unwrap();
        source.verify(&folder.join("note")).unwrap();
        staged.verify(&folder.join("staged")).unwrap();
    }
    assert_eq!(fs::read(folder.join("note")).unwrap(), b"source");
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn relative_rename_keeps_the_selected_id_and_cannot_replace_an_occupied_name() {
    let root = scratch("rename");
    let source = root.join("start");
    let target = root.join("next");
    let occupied = root.join("occupied");
    fs::write(&source, b"selected").unwrap();
    fs::write(&occupied, b"unrelated").unwrap();
    {
        let parent = Pinned::open(&root, file_stamp(&root).unwrap(), false).unwrap();
        let expected = file_stamp(&source).unwrap();
        let file = Pinned::open(&source, expected, true).unwrap();
        file.rename(&parent, OsStr::new("next")).unwrap();
        file.verify(&target).unwrap();
        assert_eq!(file_stamp(&target).unwrap().id, expected.id);
        assert!(!source.try_exists().unwrap());
        assert!(file.rename(&parent, OsStr::new("occupied")).is_err());
        file.verify(&target).unwrap();
    }
    assert_eq!(fs::read(target).unwrap(), b"selected");
    assert_eq!(fs::read(occupied).unwrap(), b"unrelated");
    fs::remove_dir_all(root).unwrap();
}
