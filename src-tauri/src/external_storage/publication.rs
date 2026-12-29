//! Only rename objects which are still pinned. Never unlink a previously
//! published file or the user's original, including on uncertain completion.

use std::io;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(super) enum Step {
    VerifyStaging,
    KeepOriginal,
    VerifyBackup,
    Publish,
    VerifyTarget,
    Restore,
    VerifyRestored,
}

// These are the last successful name changes, never predictions. On error
// the UI marks all surviving locations as unverified, even after a rename.
#[derive(Default)]
pub(super) struct Locations {
    pub backup: bool,
    pub staging: bool,
}

pub(super) fn publish(
    replacing: bool, locations: &mut Locations, mut step: impl FnMut(Step) -> io::Result<()>,
) -> io::Result<()> {
    use Step::*;
    locations.staging = true;
    step(VerifyStaging)?;
    if replacing {
        step(KeepOriginal)?;
        locations.backup = true;
        step(VerifyBackup)?;
    }
    let result = step(VerifyStaging).and_then(|()| step(Publish));
    if let Err(error) = result {
        if replacing {
            if let Err(restore) = step(VerifyBackup).and_then(|()| {
                step(Restore)?;
                locations.backup = false;
                step(VerifyRestored)
            }) {
                return Err(io::Error::other(format!("{error}. Cannot restore the original: {restore}")));
            }
        }
        return Err(error);
    }
    // A successful rename followed by a failed query is not evidence that
    // publication failed. Retain both ends and let the caller report the paths.
    locations.staging = false;
    step(VerifyTarget)
}

/// An earlier sibling can disappear or change while the next item copies.
pub(super) fn verify_copies<T: Eq>(
    completed: &[(std::path::PathBuf, T)],
    mut current: impl FnMut(&std::path::Path) -> io::Result<T>,
) -> io::Result<()> {
    for (path, expected) in completed {
        if current(path).as_ref().ok() != Some(expected) {
            return Err(io::Error::other(format!("Check the copy at {}", path.display())));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{publish, verify_copies, Locations, Step::*};
    use std::{collections::HashMap, io};

    #[test]
    fn publication_faults_leave_the_source_and_never_restore_a_foreign_backup() {
        for fault in ["swap", "stage", "lost", "edited", "foreign", "collision", "interrupted", "ok"] {
            let mut fs = HashMap::from([("source", "new"), ("stage", "new"), ("target", "original")]);
            let mut restored = false;
            let mut seen_stage = false;
            let result = publish(true, &mut Locations::default(), |step| {
                let changed = || io::Error::other("object changed");
                match step {
                    VerifyStaging => {
                        if seen_stage && fault == "stage" { fs.insert("stage", "foreign"); }
                        seen_stage = true;
                        if fs.get("stage") != Some(&"new") { return Err(changed()); }
                    }
                    KeepOriginal => {
                        let old = fs.remove("target").unwrap();
                        fs.insert("backup", old);
                        if fault == "swap" { return Err(changed()); }
                    }
                    VerifyBackup => {
                        if fs.get("backup") != Some(&"original") { return Err(changed()); }
                    }
                    Publish => {
                        if fault == "foreign" {
                            fs.insert("backup", "stranger");
                            return Err(changed());
                        }
                        if fault == "collision" {
                            fs.insert("target", "competitor");
                            return Err(changed());
                        }
                        let new = fs.remove("stage").unwrap();
                        fs.insert("target", new);
                    }
                    VerifyTarget => {
                        if fault == "lost" { fs.remove("target"); }
                        if fault == "edited" { fs.insert("target", "edited"); }
                        if fault == "interrupted" || fs.get("target") != Some(&"new") {
                            return Err(changed());
                        }
                    }
                    VerifyRestored => assert_eq!(fs["target"], "original"),
                    Restore => {
                        if fs.contains_key("target") { return Err(changed()); }
                        restored = true;
                        let old = fs.remove("backup").unwrap();
                        fs.insert("target", old);
                    }
                }
                Ok(())
            });
            assert_eq!(result.is_ok(), fault == "ok", "{fault}");
            assert_eq!(fs["source"], "new");
            assert_eq!(restored, fault == "stage");
            match fault {
                "stage" => assert_eq!(fs["target"], "original"),
                "foreign" => assert_eq!(fs["backup"], "stranger"),
                _ => assert_eq!(fs["backup"], "original"),
            }
            if fault == "collision" { assert_eq!(fs["target"], "competitor"); }
        }
    }

    #[test]
    fn only_completed_renames_move_recovery_locations_even_when_the_next_query_fails() {
        for (fault, backup, staging) in [
            (KeepOriginal, false, true), (VerifyBackup, true, true),
            (Publish, false, true), (VerifyTarget, true, false),
            (Restore, true, true), (VerifyRestored, false, true),
        ] {
            let mut paths = Locations::default();
            let result = publish(true, &mut paths, |step| {
                if step == fault || (step == Publish && matches!(fault, Restore | VerifyRestored)) {
                    return Err(io::Error::other("denied or occupied"));
                }
                Ok(())
            });
            assert!(result.is_err());
            assert_eq!((paths.backup, paths.staging), (backup, staging), "{fault:?}");
        }
    }

    #[test]
    fn a_lost_replaced_or_edited_earlier_sibling_invalidates_the_whole_copy() {
        let manifest = [("A".into(), (1, 1)), ("B".into(), (2, 1))];
        for first in [None, Some((3, 1)), Some((1, 2)), Some((1, 1))] {
            let result = verify_copies(&manifest, |path| {
                if path == std::path::Path::new("A") {
                    return first.ok_or_else(|| io::Error::other("lost"));
                }
                Ok((2, 1))
            });
            assert_eq!(result.is_ok(), first == Some((1, 1)));
        }
    }
}
