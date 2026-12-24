//! Only island-owned integration switches, never external agent configs or tokens.
use serde::{Deserialize, Serialize};
use tauri::Manager;
use super::{hooks_state::HookInstallState, *};

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct AgentTransfer { codex: bool, claude_code: bool, reply_marker: bool }

pub(crate) async fn export(app: &AppHandle) -> Result<AgentTransfer, String> {
    let hooks = get_agent_hooks_state(app.clone()).await?;
    let marker = reply_marker::get_reply_marker_state().await?;
    Ok(AgentTransfer { codex: hooks.codex != HookInstallState::NotInstalled,
        claude_code: hooks.claude_code != HookInstallState::NotInstalled, reply_marker: marker.installed })
}

impl AgentTransfer {
    /// Uses the new machine's paths and freshly generated approval endpoint, after setup.
    pub(crate) fn restore(&self, app: &AppHandle) -> Vec<String> {
        self.restore_at(crate::system::windows_home_dir(), |home| {
            let root = app.path().app_data_dir().map_err(|error| error.to_string())?;
            hook_migration::prepare(root, home, self.codex)
        }, |enabled| reply_marker::apply(enabled).map(|_| ()))
    }

    pub(super) fn restore_at(
        &self,
        home: Result<std::path::PathBuf, String>,
        scripts: impl FnOnce(&Path) -> Result<hook_migration::Scripts, String>,
        marker: impl FnOnce(bool) -> Result<(), String>,
    ) -> Vec<String> {
        use hook_migration::Change::{Install, Remove};
        let action = |enabled| if enabled { Install } else { Remove };
        let mut errors = match home {
            Ok(home) => hook_migration::apply(&home, action(self.codex), action(self.claude_code), || scripts(&home)),
            Err(error) => vec![error],
        };
        errors.extend(marker(self.reply_marker).err());
        errors
    }
}
