//! When the hidden WorkBuddy profile window is needed. It runs a WebView2 browser of its own
//! (separate data directory, so separate browser, GPU and network processes); kept open between
//! readings it held about 250 MB just to keep cookies that are also on disk and in the
//! Credential Manager. Now it opens for a reading and closes after it.

use std::time::Instant;
use tauri::WebviewWindow;

use super::snapshot::current_unix_millis;
use super::workbuddy_connection::{Connection, WorkbuddyState, REFRESH_INTERVAL};
use super::workbuddy_usage::WorkbuddyUsage;

/// The last reading while it is still fresh and its sign-in has not expired. Only the hidden
/// profile changes its cookies, and it is closed between readings, so the island's 30-second
/// polls need no browser.
pub(super) fn fresh_usage(connection: &Connection) -> Option<WorkbuddyUsage> {
    let now = Instant::now();
    let fresh = connection
        .cached
        .as_ref()
        .is_some_and(|cache| now.saturating_duration_since(cache.checked) < REFRESH_INTERVAL)
        && connection
            .renewal
            .is_none_or(|renewal| renewal.pending(now, current_unix_millis() / 1_000));
    match connection.last_state {
        Some(WorkbuddyState::Connected { usage }) if fresh => Some(usage),
        _ => None,
    }
}

/// Whether the profile can close after a reading: always, except while a sign-in is in progress.
/// A failed reading closes it too. Keeping it for the retry left it open for good wherever the
/// reading kept failing (an expired sign-in, a blocked network), the very case seen in testing.
/// A session cookie the site renewed just before such a failure is lost, and the next reading
/// recovers the same way as after a restart: the saved copy, then a visit to the site.
fn can_release(connection: &Connection) -> bool {
    !connection.signing_in && !connection.finish_login && connection.official_login_state.is_none()
}

pub(super) fn release_window(connection: &mut Connection, window: &WebviewWindow) {
    if !can_release(connection) {
        return;
    }
    // The next window restores the saved cookies first, as at startup.
    connection.restored_startup = false;
    if let Err(error) = window.destroy() {
        eprintln!("failed to close the WorkBuddy profile: {error}");
    }
}

#[cfg(test)]
mod tests {
    use super::super::workbuddy_connection::CachedUsage;
    use super::*;
    use std::time::Duration;

    fn connected(checked: Instant) -> Connection {
        let mut connection = Connection::default();
        connection.cached = Some(CachedUsage {
            fingerprint: [0; 32],
            checked,
        });
        connection.last_state = Some(WorkbuddyState::Connected {
            usage: WorkbuddyUsage::new(10.0, 100.0, 0),
        });
        connection
    }

    #[test]
    fn a_recent_reading_answers_without_the_browser_until_it_is_stale() {
        let now = Instant::now();
        assert!(fresh_usage(&connected(now)).is_some());
        assert!(fresh_usage(&connected(now - REFRESH_INTERVAL - Duration::from_secs(1))).is_none());
        assert!(fresh_usage(&Connection::default()).is_none());
        let mut failed = connected(now);
        failed.last_state = Some(WorkbuddyState::LoginRequired);
        assert!(fresh_usage(&failed).is_none());
    }

    #[test]
    fn the_profile_stays_open_only_while_signing_in() {
        assert!(can_release(&Connection::default()));
        let mut signing_in = Connection::default();
        signing_in.signing_in = true;
        assert!(!can_release(&signing_in));
        let mut finishing = Connection::default();
        finishing.finish_login = true;
        assert!(!can_release(&finishing));
        let mut official = Connection::default();
        official.official_login_state = Some("state".into());
        assert!(!can_release(&official));
    }
}
