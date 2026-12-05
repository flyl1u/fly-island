//! GitHub sync configuration, validation and remote paths.

use serde::{Deserialize, Serialize};

pub(super) const KEYRING_SERVICE: &str = "fly-island-github-sync";
pub(super) const TOKEN_ACCOUNT: &str = "token";
pub(super) const PASSPHRASE_ACCOUNT: &str = "passphrase";
pub(super) const FOLDER: &str = "fly-island";
pub(super) const FILE_NAME: &str = "fly-island.backup.json";
pub(super) const MAX_REMOTE_BYTES: usize = 64 * 1024 * 1024;
pub(super) const MAX_UPLOAD_BYTES: usize = 64 * 1024 * 1024;
pub(super) const MIN_INTERVAL_MINUTES: u32 = 5;
pub(super) const MAX_INTERVAL_MINUTES: u32 = 24 * 60;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct Config {
    pub repo: String,
    pub branch: String,
    pub folder: String,
    pub auto: bool,
    pub interval_minutes: u32,
    pub include_clipboard_history: bool,
    pub device_name: String,
    pub last_sync_at: Option<String>,
    pub last_attempt_at: Option<String>,
    pub last_local_hash: Option<String>,
    pub last_remote_sha: Option<String>,
    pub last_remote_hash: Option<String>,
    pub remote_update_available: bool,
    pub last_error: Option<String>,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            repo: String::new(),
            branch: String::new(),
            folder: String::new(),
            auto: true,
            interval_minutes: 10,
            include_clipboard_history: false,
            device_name: default_device_name(),
            last_sync_at: None,
            last_attempt_at: None,
            last_local_hash: None,
            last_remote_sha: None,
            last_remote_hash: None,
            remote_update_available: false,
            last_error: None,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SaveInput {
    pub repo: String,
    pub branch: String,
    pub folder: String,
    pub token: Option<String>,
    pub passphrase: Option<String>,
    pub auto: bool,
    pub interval_minutes: u32,
    pub include_clipboard_history: bool,
    pub device_name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct View {
    pub configured: bool,
    pub repo: String,
    pub branch: String,
    pub folder: String,
    pub has_token: bool,
    pub has_passphrase: bool,
    pub auto: bool,
    pub interval_minutes: u32,
    pub include_clipboard_history: bool,
    pub device_name: String,
    pub last_sync_at: Option<String>,
    pub remote_update_available: bool,
    pub last_error: Option<String>,
    pub remote_path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Outcome {
    pub action: &'static str,
    pub conflict_path: Option<String>,
    pub bytes: u64,
}

impl Outcome {
    pub(super) fn new(action: &'static str) -> Self {
        Self { action, conflict_path: None, bytes: 0 }
    }
}

pub(super) fn default_device_name() -> String {
    let raw = std::env::var("COMPUTERNAME").unwrap_or_else(|_| "fly-island".into());
    sanitize_device_name(&raw)
}

pub(super) fn sanitize_device_name(raw: &str) -> String {
    let name: String = raw.trim().chars()
        .map(|ch| if ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.') { ch } else { '-' })
        .take(48)
        .collect();
    if name.trim_matches('-').is_empty() { "fly-island".into() } else { name }
}

pub(super) fn normalize_repo(raw: &str) -> Result<String, String> {
    let repo = raw.trim();
    let Some((owner, name)) = repo.split_once('/') else { return Err("githubSync:badRepo".into()); };
    let valid = |part: &str| !part.is_empty() && part.len() <= 100
        && part.chars().all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.'));
    if !valid(owner) || !valid(name) || name.contains('/') {
        return Err("githubSync:badRepo".into());
    }
    Ok(format!("{owner}/{name}"))
}

pub(super) fn normalize_branch(raw: &str) -> Result<String, String> {
    let branch = raw.trim();
    if branch.len() > 200 || branch.chars().any(|ch| ch.is_control()) || branch.contains("..")
        || branch.starts_with('/') || branch.ends_with('/') {
        return Err("githubSync:badBranch".into());
    }
    Ok(branch.to_string())
}

pub(super) fn normalize_folder(raw: &str) -> Result<String, String> {
    let folder = raw.trim().trim_matches('/');
    if folder.is_empty() { return Ok(String::new()); }
    if folder.len() > 200 || folder.contains('\\') {
        return Err("githubSync:badFolder".into());
    }
    for part in folder.split('/') {
        if part.is_empty() || part == "." || part == ".." || part.chars().any(|ch| ch.is_control()) {
            return Err("githubSync:badFolder".into());
        }
    }
    Ok(folder.to_string())
}

pub(super) fn normalize_secret(raw: Option<String>, max: usize, allow_spaces: bool) -> Result<Option<String>, String> {
    let Some(value) = raw else { return Ok(None); };
    let value = value.trim();
    if value.is_empty() { return Ok(None); }
    if value.len() > max || value.chars().any(|ch| ch.is_control() || (!allow_spaces && ch.is_whitespace())) {
        return Err("githubSync:badSecret".into());
    }
    Ok(Some(value.to_string()))
}

pub(super) fn remote_path(folder: &str) -> String {
    join_path(folder, &format!("{FOLDER}/{FILE_NAME}"))
}

pub(super) fn conflict_path(folder: &str, device: &str, stamp: &str) -> String {
    join_path(folder, &format!("{FOLDER}/conflicts/{}-{stamp}.json", sanitize_device_name(device)))
}

fn join_path(folder: &str, tail: &str) -> String {
    if folder.is_empty() { tail.to_string() } else { format!("{folder}/{tail}") }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_repositories_not_in_owner_name_form() {
        assert_eq!(normalize_repo(" owner/repo ").unwrap(), "owner/repo");
        for bad in ["owner", "owner/", "/repo", "a/b/c", "own er/repo", "owner/re po"] {
            assert_eq!(normalize_repo(bad).unwrap_err(), "githubSync:badRepo");
        }
    }

    #[test]
    fn folders_never_escape_the_repository() {
        assert_eq!(normalize_folder(" /a/b/ ").unwrap(), "a/b");
        assert_eq!(normalize_folder("").unwrap(), "");
        for bad in ["../a", "a//b", "a\\b", "/", "./a"] {
            assert_eq!(normalize_folder(bad).unwrap_err(), "githubSync:badFolder");
        }
    }

    #[test]
    fn remote_paths_keep_the_magpie_like_layout() {
        assert_eq!(remote_path(""), "fly-island/fly-island.backup.json");
        assert_eq!(remote_path("backup"), "backup/fly-island/fly-island.backup.json");
        assert_eq!(conflict_path("", "PC 1", "20261205-010203"),
            "fly-island/conflicts/PC-1-20261205-010203.json");
    }

    #[test]
    fn device_names_stay_usable_in_file_names() {
        assert_eq!(sanitize_device_name("DESKTOP-ABC_1"), "DESKTOP-ABC_1");
        assert_eq!(sanitize_device_name("PC:1"), "PC-1");
        assert_eq!(sanitize_device_name("我的电脑/\\:*"), "fly-island");
        assert_eq!(sanitize_device_name("   "), "fly-island");
    }
}
