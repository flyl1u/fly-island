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

/// A same-volume cut+replace whose source contains a locked file must fail
/// directly without falling back to partial delete, preserving both sides.
#[test]
fn same_volume_cut_replace_with_locked_file_loses_nothing() {
    use std::os::windows::fs::OpenOptionsExt;

    let root = scratch("cut-locked-same");
    let source = root.join("src_photos");
    let target = root.join("dst_photos");
    fs::create_dir_all(&source).unwrap();
    fs::create_dir_all(&target).unwrap();
    fs::write(source.join("a.jpg"), b"a").unwrap();
    fs::write(source.join("b.docx"), b"b").unwrap();
    fs::write(source.join("c.jpg"), b"c").unwrap();
    fs::write(target.join("old.txt"), b"old").unwrap();

    // Hold b.docx open without FILE_SHARE_DELETE (share_mode = FILE_SHARE_READ).
    let _lock = fs::OpenOptions::new()
        .read(true)
        .share_mode(1)
        .open(source.join("b.docx"))
        .unwrap();

    let result = replace_with(&source, &target, true);
    assert!(matches!(result, Err(ReplaceError::Failed)));
    assert!(source.join("a.jpg").exists(), "a.jpg must not be deleted");
    assert!(source.join("b.docx").exists());
    assert!(source.join("c.jpg").exists());
    assert_eq!(fs::read(target.join("old.txt")).unwrap(), b"old");

    drop(_lock);
    let _ = fs::remove_dir_all(&root);
}

/// In a cross-volume cut+replace, if copying succeeds and removing the source
/// fails midway on a locked file, the newly copied destination must be kept
/// (never rolled back) so no files are lost on both sides.
#[test]
fn cross_volume_cut_replace_keeps_copied_destination_when_source_cleanup_fails() {
    use std::os::windows::fs::OpenOptionsExt;

    let root = scratch("cut-locked-cross");
    let source = root.join("src_photos");
    let target = root.join("dst_photos");
    fs::create_dir_all(&source).unwrap();
    fs::create_dir_all(&target).unwrap();
    fs::write(source.join("a.jpg"), b"a").unwrap();
    fs::write(source.join("b.docx"), b"b").unwrap();
    fs::write(source.join("c.jpg"), b"c").unwrap();
    fs::write(target.join("old.txt"), b"old").unwrap();

    let _lock = fs::OpenOptions::new()
        .read(true)
        .share_mode(1)
        .open(source.join("b.docx"))
        .unwrap();

    let result = replace_with_strategy(&source, &target, true, true);
    assert!(matches!(result, Err(ReplaceError::SourceCleanupFailed(_))));
    // Destination has all three files intact; old backup is gone.
    assert_eq!(fs::read(target.join("a.jpg")).unwrap(), b"a");
    assert_eq!(fs::read(target.join("b.docx")).unwrap(), b"b");
    assert_eq!(fs::read(target.join("c.jpg")).unwrap(), b"c");
    assert!(!target.join("old.txt").exists());

    drop(_lock);
    let _ = fs::remove_dir_all(&root);
}
