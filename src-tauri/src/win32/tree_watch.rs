//! Whether anything in a folder tree changed since the last look (FindFirstChangeNotificationW),
//! so a poll can skip listing and stat-ing hundreds of files that did not change.

use std::path::Path;

use windows::{
    core::HSTRING,
    Win32::{
        Foundation::{HANDLE, WAIT_OBJECT_0},
        Storage::FileSystem::{
            FindCloseChangeNotification, FindFirstChangeNotificationW, FindNextChangeNotification,
            FILE_NOTIFY_CHANGE_DIR_NAME, FILE_NOTIFY_CHANGE_FILE_NAME, FILE_NOTIFY_CHANGE_LAST_WRITE,
            FILE_NOTIFY_CHANGE_SIZE,
        },
        System::Threading::WaitForSingleObject,
    },
};

/// A change notification on a folder and everything under it: files and folders created,
/// deleted or renamed, and files written.
pub(crate) struct TreeWatch(HANDLE);

// SAFETY: a change-notification handle is a kernel object handle; it may be waited on, re-armed
// and closed from any thread, and TreeWatch is the only owner.
unsafe impl Send for TreeWatch {}

impl TreeWatch {
    /// `None` when the folder does not exist or cannot be watched.
    pub(crate) fn new(dir: &Path) -> Option<Self> {
        let filter = FILE_NOTIFY_CHANGE_FILE_NAME
            | FILE_NOTIFY_CHANGE_DIR_NAME
            | FILE_NOTIFY_CHANGE_LAST_WRITE
            | FILE_NOTIFY_CHANGE_SIZE;
        // SAFETY: the path is a NUL-terminated HSTRING alive for the call; the returned handle is
        // owned by TreeWatch, whose Drop closes it.
        let handle = unsafe { FindFirstChangeNotificationW(&HSTRING::from(dir.as_os_str()), true, filter) }.ok()?;
        (!handle.is_invalid()).then_some(Self(handle))
    }

    /// Whether something changed since the watch started or since the last `Some(true)`, without
    /// waiting; a change re-arms the watch. `None` when the watch broke (the folder was removed
    /// or renamed): it reports nothing more, so the caller should drop it and look again.
    pub(crate) fn take_changed(&mut self) -> Option<bool> {
        // SAFETY: `self.0` is a live change-notification handle; a zero timeout only polls it.
        if unsafe { WaitForSingleObject(self.0, 0) } != WAIT_OBJECT_0 {
            return Some(false);
        }
        // SAFETY: as above; FindNextChangeNotification re-arms a signalled notification handle.
        unsafe { FindNextChangeNotification(self.0) }.ok()?;
        Some(true)
    }
}

impl Drop for TreeWatch {
    fn drop(&mut self) {
        // SAFETY: `self.0` came from FindFirstChangeNotificationW and is closed only here.
        let _ = unsafe { FindCloseChangeNotification(self.0) };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// One change can signal more than once (a new file is created, then written), so the test
    /// takes every pending signal.
    fn changed(watch: &mut TreeWatch) -> bool {
        let mut any = false;
        for _ in 0..16 {
            if watch.take_changed() != Some(true) {
                break;
            }
            any = true;
        }
        any
    }

    #[test]
    fn reports_files_created_and_written_below_the_folder() {
        let root = std::env::temp_dir().join(format!("fly-island-tree-watch-{}", std::process::id()));
        let nested = root.join("a").join("b");
        std::fs::create_dir_all(&nested).unwrap();
        let mut watch = TreeWatch::new(&root).unwrap();
        assert!(!changed(&mut watch));

        std::fs::write(nested.join("session.jsonl"), "{}\n").unwrap();
        assert!(changed(&mut watch));
        assert!(!changed(&mut watch));

        use std::io::Write;
        let mut file = std::fs::OpenOptions::new().append(true).open(nested.join("session.jsonl")).unwrap();
        file.write_all(b"{}\n").unwrap();
        drop(file);
        assert!(changed(&mut watch));

        drop(watch);
        std::fs::remove_dir_all(&root).unwrap();
        assert!(TreeWatch::new(&root).is_none());
    }
}
