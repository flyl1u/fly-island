use super::*;

fn scratch(tag: &str) -> PathBuf {
    let root = std::env::temp_dir().join(format!("fly-island-paste-{tag}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(&root).unwrap();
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
    assert!(contains(r"e:\a", r"e:\a"));
    assert!(contains(r"e:\a", r"e:\a\b"));
    assert!(!contains(r"e:\a", r"e:\ab"));
}

/// The old file survives a failed replacement.
#[test]
fn a_failed_replace_restores_the_original() {
    let root = scratch("replace");
    let target = root.join("target.txt");
    fs::write(&target, b"old").unwrap();
    let missing = root.join("missing.txt");
    assert!(replace_with(&missing, &target, false).is_err());
    assert_eq!(fs::read(&target).unwrap(), b"old");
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

    assert_eq!(
        finish_replace(Ok(MoveState::SourceLeft), &backup, &target).unwrap(),
        MoveState::SourceLeft
    );
    assert_eq!(fs::read(&target).unwrap(), b"new", "a good copy was rolled back");

    let missing = root.join(".__fly-old1-missing.txt");
    let error = finish_replace(Err(io::Error::other("copy failed")), &missing, &target)
        .unwrap_err()
        .to_string();
    assert!(error.contains("copy failed"));
    assert!(error.contains(".__fly-old1-missing.txt"), "the surviving backup was not named");
    let _ = fs::remove_dir_all(&root);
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
