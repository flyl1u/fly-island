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
fn folders_are_copied_recursively() {
    let root = scratch("copy");
    fs::create_dir_all(root.join("from/nested")).unwrap();
    fs::write(root.join("from/nested/a.txt"), b"a").unwrap();
    fs::write(root.join("from/b.txt"), b"b").unwrap();

    copy_tree(&root.join("from"), &root.join("to")).unwrap();
    assert_eq!(fs::read(root.join("to/nested/a.txt")).unwrap(), b"a");
    assert_eq!(fs::read(root.join("to/b.txt")).unwrap(), b"b");
    let _ = fs::remove_dir_all(&root);
}

/// Replacing a file next to itself must keep the original content.
#[test]
fn replacing_a_file_with_itself_is_a_no_op() {
    let root = scratch("self");
    let file = root.join("note.txt");
    fs::write(&file, b"keep me").unwrap();
    assert!(same_item(&file, &file));
    assert!(!same_item(&file, &root.join("other.txt")));
    assert_eq!(fs::read(&file).unwrap(), b"keep me");
    let _ = fs::remove_dir_all(&root);
}

/// The case-insensitive comparison is what stops a self-copy on Windows.
#[test]
fn paths_compare_case_insensitively() {
    let root = scratch("case");
    fs::write(root.join("Report.TXT"), b"x").unwrap();
    assert!(same_item(&root.join("Report.TXT"), &root.join("report.txt")));
    assert!(contains("a", "a"));
    assert!(contains("a", r"a\b"));
    assert!(!contains("a", "ab"));
    let _ = fs::remove_dir_all(&root);
}

/// The old file survives a failed replacement.
#[test]
fn a_failed_replace_restores_the_original() {
    let root = scratch("replace");
    let target = root.join("target.txt");
    fs::write(&target, b"old").unwrap();
    let missing = root.join("missing.txt");
    use std::os::windows::fs::MetadataExt;
    let before = fs::metadata(&target).unwrap().file_attributes();
    assert!(replace_with(&missing, &target, false, file_stamp(&target).unwrap()).is_err());
    assert_eq!(fs::read(&target).unwrap(), b"old");
    assert_eq!(fs::metadata(&target).unwrap().file_attributes(), before);
    let _ = fs::remove_dir_all(&root);
}

/// A copy that landed is never rolled back because the source could not be
/// fully deleted. Reviewer's case: one held `.docx` in a folder aborts
/// `remove_dir_all` halfway through.
#[test]
fn a_partial_source_delete_keeps_the_complete_copy() {
    let root = scratch("partial");
    let from = root.join("from");
    let to = root.join("to");
    fs::create_dir_all(&from).unwrap();
    fs::write(from.join("a.jpg"), b"a").unwrap();
    // Rust's default share mode allows DELETE; an explicit one without it
    // is how a Word document blocks deletion on Windows.
    use std::os::windows::fs::OpenOptionsExt;
    fs::write(from.join("b.docx"), b"b").unwrap();
    let held = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .share_mode(windows::Win32::Storage::FileSystem::FILE_SHARE_READ.0
            | windows::Win32::Storage::FileSystem::FILE_SHARE_WRITE.0)
        .open(from.join("b.docx"))
        .unwrap();
    fs::write(from.join("c.jpg"), b"c").unwrap();

    assert_eq!(copy_then_remove(&from, &to).unwrap(), MoveState::SourceLeft);
    for name in ["a.jpg", "b.docx", "c.jpg"] {
        assert!(to.join(name).exists(), "the copy lost {name}");
    }
    assert!(from.join("b.docx").exists(), "the held source was removed");
    drop(held);
    let _ = fs::remove_dir_all(&root);
}

/// A complete replacement survives a partial source cleanup, and a failed
/// rollback names the backup instead of silently losing the original.
#[test]
fn a_partial_move_does_not_roll_back_the_replacement() {
    let root = scratch("partial-replace");
    let target = root.join("target.txt");
    let backup = root.join(".__fly-old0-target.txt");
    fs::write(&target, b"new").unwrap();
    fs::write(&backup, b"old").unwrap();

    let original = file_stamp(&backup).unwrap();
    assert_eq!(
        finish_replace(Ok(MoveState::SourceLeft), &backup, &target, original).unwrap(),
        MoveState::SourceLeft
    );
    assert_eq!(fs::read(&target).unwrap(), b"new", "a good copy was rolled back");

    let missing = root.join(".__fly-old1-missing.txt");
    let error = finish_replace(Err(io::Error::other("copy failed")), &missing, &target, original)
        .unwrap_err()
        .to_string();
    assert!(error.contains("copy failed"));
    assert!(error.contains(".__fly-old1-missing.txt"), "the surviving backup was not named");
    assert_eq!(fs::read(&target).unwrap(), b"new");
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn competing_writer_survives_copy_move_and_failed_rollback() {
    let root = scratch("race");
    let source = root.join("source");
    let target = root.join("target");
    let backup = root.join("backup");
    fs::write(&source, b"new").unwrap();
    fs::write(&target, b"other writer").unwrap();
    fs::write(&backup, b"original").unwrap();
    let stamp = file_stamp(&backup).unwrap();
    assert!(copy_tree(&source, &target).is_err());
    assert!(move_path(&source, &target).is_err());
    let error = finish_replace(Err(io::Error::other("write failed")), &backup, &target, stamp)
        .unwrap_err().to_string();
    assert!(error.contains(&backup.display().to_string()));
    assert_eq!(fs::read(&target).unwrap(), b"other writer");
    assert_eq!(fs::read(&source).unwrap(), b"new");
    assert_eq!(fs::read(&backup).unwrap(), b"original");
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
fn cut_cleanup_leaves_new_and_changed_source_files_alone() {
    let root = scratch("late");
    let source = root.join("source");
    let target = root.join("target");
    fs::create_dir(&source).unwrap();
    fs::write(source.join("note"), b"original").unwrap();
    let copied = copy_tree(&source, &target).unwrap();
    fs::write(source.join("late"), b"late").unwrap();
    assert_eq!(remove_copied(copied), MoveState::SourceLeft);
    assert_eq!(fs::read(source.join("late")).unwrap(), b"late");
    let copied = copy_tree(&source.join("late"), &target.join("late")).unwrap();
    fs::write(source.join("late"), b"edited").unwrap();
    assert_eq!(remove_copied(copied), MoveState::SourceLeft);
    assert_eq!(fs::read(source.join("late")).unwrap(), b"edited");
    assert_eq!(fs::read(target.join("late")).unwrap(), b"late");
    fs::remove_dir_all(root).unwrap();
}

/// Same-volume rename failures must not fall back to a copy that could be
/// deleted halfway through. A non-empty target makes the rename fail on the
/// same volume, the way a held file does.
#[test]
fn a_same_volume_rename_failure_does_not_fall_back_to_copy() {
    let root = scratch("held");
    let from = root.join("from");
    fs::create_dir_all(&from).unwrap();
    fs::write(from.join("a.txt"), b"a").unwrap();
    let to = root.join("to");
    fs::create_dir_all(&to).unwrap();
    fs::write(to.join("keep.txt"), b"keep").unwrap();

    assert!(move_path(&from, &to).is_err());
    assert!(!to.join("a.txt").exists(), "a failed move left a copied source");
    assert_eq!(fs::read(from.join("a.txt")).unwrap(), b"a");
    assert_eq!(fs::read(to.join("keep.txt")).unwrap(), b"keep");
    let _ = fs::remove_dir_all(&root);
}

/// A link must never be walked: it could point anywhere on the host.
#[test]
fn links_are_not_copied() {
    let root = scratch("link");
    fs::create_dir_all(root.join("dir")).unwrap();
    fs::write(root.join("dir/real.txt"), b"x").unwrap();
    #[cfg(windows)]
    {
        let link = root.join("dir/link.txt");
        if std::os::windows::fs::symlink_file(root.join("dir/real.txt"), &link).is_ok() {
            let error = copy_tree(&root.join("dir"), &root.join("copy")).unwrap_err();
            assert!(error.to_string().contains("symbolic links"));
        }
    }
    let _ = fs::remove_dir_all(&root);
}
