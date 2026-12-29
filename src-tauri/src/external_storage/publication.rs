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
}

pub(super) fn publish(replacing: bool, mut step: impl FnMut(Step) -> io::Result<()>) -> io::Result<()> {
    use Step::*;
    step(VerifyStaging)?;
    if replacing {
        step(KeepOriginal)?;
        step(VerifyBackup)?;
    }
    let result = step(VerifyStaging).and_then(|()| step(Publish));
    if let Err(error) = result {
        if replacing {
            if let Err(restore) = step(VerifyBackup).and_then(|()| step(Restore)) {
                return Err(io::Error::other(format!("{error}. Cannot restore the original: {restore}")));
            }
        }
        return Err(error);
    }
    // A successful rename followed by a failed query is not evidence that
    // publication failed. Retain both ends and let the caller report the paths.
    step(VerifyTarget)
}

#[cfg(test)]
mod tests {
    use super::{publish, Step::*};
    use std::{collections::HashMap, io};

    #[test]
    fn publication_faults_leave_the_source_and_never_restore_a_foreign_backup() {
        for fault in ["swap", "stage", "lost", "edited", "foreign", "collision", "interrupted", "ok"] {
            let mut fs = HashMap::from([("source", "new"), ("stage", "new"), ("target", "original")]);
            let mut restored = false;
            let mut seen_stage = false;
            let result = publish(true, |step| {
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
}
