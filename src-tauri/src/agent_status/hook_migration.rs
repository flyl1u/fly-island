//! Hooks written before the rename call scripts in the former data directory, which the startup
//! migration has moved, so every hook call would fail until the user reinstalled them. At startup
//! the island rewrites them once, for each agent whose config still holds a former hook, with the
//! same install functions the settings button uses (which replace only the island's own entries).

use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};

use super::{
    approval_hook, claude_hooks::{install_claude_code_status_hooks, ApprovalHook}, codex_version,
    codex_hooks::install_codex_status_hooks, install_agent_hook_scripts, uninstall, AGENT_RUNNING_SCRIPT_FILE_NAME, AGENT_STATUS_SCRIPT_FILE_NAME,
};
use crate::{legacy_migration, system::windows_home_dir};

/// Called from setup, after the approval endpoint has started, so the repaired Claude Code hooks
/// keep their approval entry.
pub(crate) fn repair_legacy_hooks(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        if let Err(error) = repair(&app) {
            eprintln!("failed to update agent hooks written before the rename: {error}");
        }
    });
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Change {
    Keep,
    Install,
    Remove,
}

pub(super) struct Scripts {
    pub(super) root: PathBuf,
    pub(super) asynchronous: bool,
    pub(super) approval: Option<ApprovalHook>,
}

pub(super) fn prepare(root: PathBuf, home: &Path, codex: bool) -> Result<Scripts, String> {
    install_agent_hook_scripts(&root)?;
    Ok(Scripts {
        root,
        asynchronous: codex && codex_version::codex_runs_async_hooks(home) == Some(true),
        approval: approval_hook(),
    })
}

// Only installations depend on the shared scripts. Each config can fail independently.
pub(super) fn apply(
    home: &Path,
    codex: Change,
    claude: Change,
    prepare_scripts: impl FnOnce() -> Result<Scripts, String>,
) -> Vec<String> {
    let codex_path = home.join(".codex/config.toml");
    let claude_path = home.join(".claude/settings.json");
    let mut errors = Vec::new();
    if codex == Change::Remove {
        errors.extend(uninstall::remove_codex_hooks(&codex_path).err());
    }
    if claude == Change::Remove {
        errors.extend(uninstall::remove_claude_code_hooks(&claude_path).err());
    }
    if codex != Change::Install && claude != Change::Install {
        return errors;
    }
    let scripts = match prepare_scripts() {
        Ok(scripts) => scripts,
        Err(error) => {
            errors.push(format!("Hook scripts unavailable. Installation skipped. {error}"));
            return errors;
        }
    };
    let running = scripts.root.join(AGENT_RUNNING_SCRIPT_FILE_NAME);
    let status = scripts.root.join(AGENT_STATUS_SCRIPT_FILE_NAME);
    if codex == Change::Install {
        errors.extend(install_codex_status_hooks(&codex_path, &running, &status, scripts.asynchronous).err());
    }
    if claude == Change::Install {
        errors.extend(install_claude_code_status_hooks(&claude_path, &running, &status, scripts.approval.as_ref()).err());
    }
    errors
}

pub(super) fn finish(errors: Vec<String>) -> Result<(), String> {
    if errors.is_empty() { Ok(()) } else { Err(errors.join("\n")) }
}

fn repair(app: &AppHandle) -> Result<(), String> {
    let home = windows_home_dir()?;
    repair_at(&home, |codex| {
        let root = app.path().app_data_dir().map_err(|error| error.to_string())?;
        prepare(root, &home, codex)
    })
}

fn repair_at(home: &Path, scripts: impl FnOnce(bool) -> Result<Scripts, String>) -> Result<(), String> {
    let mut errors = Vec::new();
    let mut change = |path: &str, has_legacy: fn(&str) -> bool| match uninstall::read_config(&home.join(path)) {
        Ok(Some(text)) if legacy_migration::contains_legacy_hook_signature(&text) && has_legacy(&text) => Change::Install,
        Err(error) => {
            errors.push(error);
            Change::Keep
        }
        _ => Change::Keep,
    };
    let codex = change(".codex/config.toml", super::codex_hooks::has_legacy_command);
    let claude = change(".claude/settings.json", |text| {
        use super::claude_hooks::{ambiguous_hooks, managed_hook_count, parse_settings};
        let Ok(config) = parse_settings(text) else { return true };
        config.get("hooks").is_some_and(|hooks| hooks.as_object().is_none_or(|hooks| {
            ambiguous_hooks(hooks) || managed_hook_count(hooks, true) > 0
        }))
    });
    errors.extend(apply(home, codex, claude, || scripts(codex == Change::Install)));
    finish(errors)
}

#[cfg(test)]
#[path = "hook_migration_tests.rs"]
mod tests;
