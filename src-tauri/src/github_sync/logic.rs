//! What a sync should do, given the local backup, the remote one and the last sync.

use super::model::Config;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Decision {
    UpToDate,
    Upload,
    RemoteUpdate,
    Conflict,
}

pub(super) fn decide(local_hash: &str, remote_hash: Option<&str>, state: &Config) -> Decision {
    let Some(remote_hash) = remote_hash else { return Decision::Upload; };
    if local_hash == remote_hash {
        return Decision::UpToDate;
    }
    match (state.last_local_hash.as_deref(), state.last_remote_hash.as_deref()) {
        (None, None) => Decision::RemoteUpdate,
        (Some(last_local), Some(last_remote)) => {
            if remote_hash == last_remote {
                Decision::Upload
            } else if local_hash == last_local {
                Decision::RemoteUpdate
            } else {
                Decision::Conflict
            }
        }
        _ => Decision::Conflict,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state(local: Option<&str>, remote: Option<&str>) -> Config {
        Config { last_local_hash: local.map(Into::into), last_remote_hash: remote.map(Into::into), ..Config::default() }
    }

    #[test]
    fn a_first_backup_goes_up_and_an_identical_remote_is_left_alone() {
        assert_eq!(decide("a", None, &state(None, None)), Decision::Upload);
        assert_eq!(decide("a", Some("a"), &state(None, None)), Decision::UpToDate);
    }

    #[test]
    fn a_fresh_computer_with_a_remote_backup_is_told_to_restore() {
        assert_eq!(decide("mine", Some("theirs"), &state(None, None)), Decision::RemoteUpdate);
    }

    #[test]
    fn one_side_changing_is_not_a_conflict() {
        assert_eq!(decide("new", Some("old"), &state(Some("old"), Some("old"))), Decision::Upload);
        assert_eq!(decide("old", Some("new"), &state(Some("old"), Some("old"))), Decision::RemoteUpdate);
    }

    #[test]
    fn both_sides_changing_is_a_conflict() {
        assert_eq!(decide("mine", Some("theirs"), &state(Some("old"), Some("old"))), Decision::Conflict);
    }

    #[test]
    fn a_half_remembered_sync_is_treated_as_a_conflict() {
        assert_eq!(decide("mine", Some("theirs"), &state(Some("old"), None)), Decision::Conflict);
    }
}
