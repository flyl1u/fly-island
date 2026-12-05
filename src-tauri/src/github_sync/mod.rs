//! GitHub sync: an encrypted configuration backup kept in a private repository.

mod github;
mod logic;
mod model;
mod seal;

use std::{collections::BTreeMap, fs, path::PathBuf};

use keyring::{Entry, Error as KeyringError};
use tauri::Manager;

use github::GitHub;
use logic::{decide, Decision};
use model::*;

const CONFIG_FILE: &str = "github-sync.json";
static SYNC_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

fn now() -> String { chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true) }
fn stamp() -> String { chrono::Utc::now().format("%Y%m%d-%H%M%S").to_string() }

fn read_secret(account: &str) -> Result<Option<String>, String> {
    let entry = Entry::new(KEYRING_SERVICE, account).map_err(|_| "githubSync:keyring".to_string())?;
    match entry.get_password() {
        Ok(value) if !value.trim().is_empty() => Ok(Some(value)),
        Ok(_) | Err(KeyringError::NoEntry) => Ok(None),
        Err(_) => Err("githubSync:keyring".into()),
    }
}

fn write_secret(account: &str, value: &str) -> Result<(), String> {
    Entry::new(KEYRING_SERVICE, account).map_err(|_| "githubSync:keyring".to_string())?
        .set_password(value).map_err(|_| "githubSync:keyring".to_string())
}

fn config_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map(|root| root.join(CONFIG_FILE)).map_err(|e| e.to_string())
}

fn load_config(app: &tauri::AppHandle) -> Config {
    config_path(app).ok()
        .and_then(|path| fs::read(path).ok())
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

fn save_config(app: &tauri::AppHandle, config: &Config) -> Result<(), String> {
    let path = config_path(app)?;
    if let Some(parent) = path.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
    let bytes = serde_json::to_vec_pretty(config).map_err(|e| e.to_string())?;
    fs::write(path, bytes).map_err(|e| format!("githubSync:writeState:{e}"))
}

fn view(_app: &tauri::AppHandle, config: &Config) -> View {
    let has_token = read_secret(TOKEN_ACCOUNT).unwrap_or(None).is_some();
    let has_passphrase = read_secret(PASSPHRASE_ACCOUNT).unwrap_or(None).is_some();
    View {
        configured: !config.repo.is_empty() && has_token,
        repo: config.repo.clone(),
        branch: config.branch.clone(),
        folder: config.folder.clone(),
        has_token,
        has_passphrase,
        auto: config.auto,
        interval_minutes: config.interval_minutes,
        include_clipboard_history: config.include_clipboard_history,
        device_name: config.device_name.clone(),
        last_sync_at: config.last_sync_at.clone(),
        remote_update_available: config.remote_update_available,
        last_error: config.last_error.clone(),
        remote_path: remote_path(&config.folder),
    }
}

fn reset_state(config: &mut Config) {
    config.last_sync_at = None;
    config.last_attempt_at = None;
    config.last_local_hash = None;
    config.last_remote_sha = None;
    config.last_remote_hash = None;
    config.remote_update_available = false;
    config.last_error = None;
}

fn due(config: &Config) -> bool {
    let Some(last) = config.last_attempt_at.as_deref() else { return true; };
    let Ok(last) = chrono::DateTime::parse_from_rfc3339(last) else { return true; };
    let elapsed = chrono::Utc::now().signed_duration_since(last.with_timezone(&chrono::Utc));
    elapsed.num_minutes() >= i64::from(config.interval_minutes.max(MIN_INTERVAL_MINUTES))
}

async fn sync(app: &tauri::AppHandle, local_storage: BTreeMap<String, String>,
    force_upload: bool, auto: bool,
) -> Result<Outcome, String> {
    let _guard = SYNC_LOCK.lock().await;
    let mut config = load_config(app);
    if auto {
        if !config.auto || config.repo.is_empty() { return Ok(Outcome::new("disabled")); }
        if !due(&config) { return Ok(Outcome::new("idle")); }
    }
    if config.repo.is_empty() { return Err("githubSync:notConfigured".into()); }
    let token = read_secret(TOKEN_ACCOUNT)?.ok_or("githubSync:tokenMissing")?;
    if auto {
        config.last_attempt_at = Some(now());
        save_config(app, &config)?;
    }
    let passphrase = read_secret(PASSPHRASE_ACCOUNT)?;
    let github = GitHub::new(&token, &config.repo)?;
    let info = github.repo_info().await?;
    let branch = if config.branch.is_empty() { info.default_branch } else { config.branch.clone() };
    let path = remote_path(&config.folder);

    let backup = crate::config_transfer::build_backup(app, local_storage,
        config.include_clipboard_history, now()).await?;
    let local_hash = crate::config_transfer::backup_hash(&backup)?;
    let remote = github.read_file(&path, &branch).await?;
    let remote_sha = remote.as_ref().map(|file| file.sha.clone());
    let remote_bytes = remote.as_ref().map(|file| file.bytes.as_slice());
    let opened = match remote_bytes {
        None => None,
        Some(bytes) => match seal::open(bytes) {
            Ok(opened) => Some(opened),
            Err(_) if force_upload => None,
            Err(error) => return Err(error),
        },
    };
    let remote_hash = opened.as_ref().map(|opened| opened.backup_hash.as_str());
    let decision = decide(&local_hash, remote_hash, &config);

    if decision == Decision::UpToDate {
        config.last_sync_at = Some(now());
        config.last_local_hash = Some(local_hash);
        config.last_remote_sha = remote_sha;
        config.last_remote_hash = remote_hash.map(str::to_string);
        config.remote_update_available = false;
        config.last_error = None;
        save_config(app, &config)?;
        return Ok(Outcome::new("upToDate"));
    }
    if decision == Decision::RemoteUpdate && !force_upload {
        config.last_remote_sha = remote_sha;
        config.last_remote_hash = remote_hash.map(str::to_string);
        config.remote_update_available = true;
        config.last_error = None;
        save_config(app, &config)?;
        return Ok(Outcome::new("remoteUpdateAvailable"));
    }

    let should_archive = remote_bytes.is_some() && (force_upload || decision != Decision::Upload);
    let mut conflict = None;
    if should_archive {
        let path = conflict_path(&config.folder, &config.device_name, &stamp());
        let bytes = remote_bytes.ok_or("githubSync:remoteCorrupt")?;
        github.write_file(&path, &branch, bytes,
            "fly-island: keep the other computer's backup", None, config.branch.is_empty()).await?;
        conflict = Some(path);
    }

    let payload = seal::seal(&backup, &config.device_name, &now(), passphrase.as_deref())?;
    let written = github.write_file(&path, &branch, &payload,
        "fly-island: back up configuration", remote_sha.as_deref(),
        remote_sha.is_none() && config.branch.is_empty()).await?;
    config.last_sync_at = Some(now());
    config.last_local_hash = Some(local_hash.clone());
    config.last_remote_sha = Some(written.blob_sha);
    config.last_remote_hash = Some(local_hash);
    config.remote_update_available = false;
    config.last_error = None;
    save_config(app, &config)?;
    Ok(Outcome {
        action: if conflict.is_some() { "uploadedWithConflict" } else { "uploaded" },
        conflict_path: conflict,
        bytes: payload.len() as u64,
    })
}

#[tauri::command]
pub async fn github_sync_get(app: tauri::AppHandle) -> Result<View, String> {
    let config = load_config(&app);
    Ok(view(&app, &config))
}

#[tauri::command]
pub async fn github_sync_save(app: tauri::AppHandle, input: SaveInput) -> Result<View, String> {
    let mut config = load_config(&app);
    if input.repo.trim().is_empty() { return Err("githubSync:repoRequired".into()); }
    let repo = normalize_repo(&input.repo)?;
    let branch = normalize_branch(&input.branch)?;
    let folder = normalize_folder(&input.folder)?;
    let device_name = sanitize_device_name(&input.device_name);
    let interval_minutes = input.interval_minutes.clamp(MIN_INTERVAL_MINUTES, MAX_INTERVAL_MINUTES);
    let saved_token = read_secret(TOKEN_ACCOUNT)?;
    let token = normalize_secret(input.token, 512, false)?;
    let effective_token = token.as_deref().or(saved_token.as_deref())
        .ok_or_else(|| "githubSync:tokenRequired".to_string())?;
    let passphrase = normalize_secret(input.passphrase, 256, true)?;
    if let Some(passphrase) = &passphrase {
        if effective_token == passphrase { return Err("githubSync:sameSecret".into()); }
    }
    // Validate the repository and token before persisting anything. A made-up owner/repo
    // or a token without write access should show an error on Save, not on the next sync.
    let github = GitHub::new(effective_token, &repo)?;
    let info = github.repo_info().await?;
    if branch.is_empty() && info.default_branch.is_empty() {
        return Err("githubSync:emptyRepo".into());
    }
    if !branch.is_empty() { github.verify_branch(&branch).await?; }
    let token_changed = token.as_deref().is_some_and(|value| saved_token.as_deref() != Some(value));
    let destination_changed = repo != config.repo || branch != config.branch || folder != config.folder;
    let passphrase_changed = passphrase.is_some();
    if let Some(token) = token { write_secret(TOKEN_ACCOUNT, &token)?; }
    if let Some(passphrase) = passphrase { write_secret(PASSPHRASE_ACCOUNT, &passphrase)?; }
    if destination_changed || passphrase_changed || token_changed { reset_state(&mut config); }
    config.repo = repo;
    config.branch = branch;
    config.folder = folder;
    config.auto = input.auto;
    config.interval_minutes = interval_minutes;
    config.include_clipboard_history = input.include_clipboard_history;
    config.device_name = device_name;
    config.last_error = None;
    save_config(&app, &config)?;
    Ok(view(&app, &config))
}

#[tauri::command]
pub async fn github_sync_now(app: tauri::AppHandle, local_storage: BTreeMap<String, String>,
    force_upload: bool,
) -> Result<Outcome, String> {
    let result = sync(&app, local_storage, force_upload, false).await;
    if let Err(error) = &result {
        let mut config = load_config(&app);
        config.last_error = Some(error.clone());
        let _ = save_config(&app, &config);
    }
    result
}

#[tauri::command]
pub async fn github_sync_auto_tick(app: tauri::AppHandle, local_storage: BTreeMap<String, String>)
    -> Result<Outcome, String>
{
    match sync(&app, local_storage, false, true).await {
        Ok(outcome) => Ok(outcome),
        Err(error) => {
            let mut config = load_config(&app);
            config.last_error = Some(error);
            let _ = save_config(&app, &config);
            Ok(Outcome::new("error"))
        }
    }
}

#[tauri::command]
pub async fn github_sync_restore(app: tauri::AppHandle, local_storage: BTreeMap<String, String>,
    force: bool,
) -> Result<(), String> {
    let _guard = SYNC_LOCK.lock().await;
    let mut config = load_config(&app);
    if config.repo.is_empty() { return Err("githubSync:notConfigured".into()); }
    let token = read_secret(TOKEN_ACCOUNT)?.ok_or("githubSync:tokenMissing")?;
    let passphrase = read_secret(PASSPHRASE_ACCOUNT)?;
    let github = GitHub::new(&token, &config.repo)?;
    let info = github.repo_info().await?;
    let branch = if config.branch.is_empty() { info.default_branch } else { config.branch.clone() };
    let path = remote_path(&config.folder);
    let remote = github.read_file(&path, &branch).await?.ok_or("githubSync:noRemote")?;
    let opened = seal::open(&remote.bytes)?;
    let backup = opened.decrypt(passphrase.as_deref())?;
    if crate::config_transfer::backup_hash(&backup)? != opened.backup_hash {
        return Err("githubSync:remoteCorrupt".into());
    }
    if !force {
        let local = crate::config_transfer::build_backup(&app, local_storage,
            config.include_clipboard_history, now()).await?;
        let local_hash = crate::config_transfer::backup_hash(&local)?;
        let known = config.last_local_hash.as_deref() == Some(local_hash.as_str());
        if !known && local_hash != opened.backup_hash {
            return Err("githubSync:localChanges".into());
        }
    }
    let includes_clipboard_history = crate::config_transfer::stage_backup(&app, backup)?;
    let remote_hash = opened.backup_hash.clone();
    config.include_clipboard_history = includes_clipboard_history;
    config.last_sync_at = Some(now());
    config.last_local_hash = Some(remote_hash.clone());
    config.last_remote_hash = Some(remote_hash);
    config.last_remote_sha = Some(remote.sha);
    config.remote_update_available = false;
    config.last_error = None;
    save_config(&app, &config)?;
    app.restart();
}

macro_rules! tauri_commands {
    ($next:ident [$($done:tt)*] $($rest:tt)*) => {
        $next!([$($done)* crate::github_sync::github_sync_get, crate::github_sync::github_sync_save,
            crate::github_sync::github_sync_now, crate::github_sync::github_sync_auto_tick,
            crate::github_sync::github_sync_restore,
        ] $($rest)*)
    };
}
pub(crate) use tauri_commands;
