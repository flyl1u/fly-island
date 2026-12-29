//! Managed hook block in the Codex `config.toml`.

use std::{fs, ops::Range, path::Path};
use toml_edit::{visit::Visit, Document, Item, Table};
use crate::legacy_migration;

use super::{
    claude_hooks::APPROVAL_HOOK_TIMEOUT_SECONDS, write_text_file, AGENT_APPROVAL_SCRIPT_FILE_NAME,
    AGENT_RUNNING_NOTIFICATION_ARG, AGENT_RUNNING_SCRIPT_FILE_NAME, AGENT_SESSION_SCRIPT_FILE_NAME,
    AGENT_STATUS_SCRIPT_FILE_NAME,
};

pub(super) const FLY_ISLAND_AGENT_HOOK_BLOCK_BEGIN: &str = "# BEGIN Fly Island Agent Status Hooks";
pub(super) const FLY_ISLAND_AGENT_HOOK_BLOCK_END: &str = "# END Fly Island Agent Status Hooks";

pub(super) fn install_codex_status_hooks(
    config_path: &Path,
    running_script_path: &Path,
    status_script_path: &Path,
    async_session_start: bool,
) -> Result<(), String> {
    let content = match fs::read_to_string(config_path) {
        Ok(content) => content,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(error) => {
            return Err(format!(
                "Failed to read Codex config {}: {error}",
                config_path.display()
            ));
        }
    };
    // Never include parser diagnostics here. The offending line may contain credentials.
    let invalid_config = || format!(
        "Cannot safely update Codex config {}. Check the TOML and hook tables.",
        config_path.display()
    );
    let cleaned = remove_managed_codex_hook_block(&content).ok_or_else(invalid_config)?;
    let block = build_codex_hook_block(running_script_path, status_script_path, async_session_start);
    let mut next_content = cleaned.trim_end().to_string();
    if !next_content.is_empty() {
        next_content.push_str("\n\n");
    }
    next_content.push_str(&block);

    Document::parse(&next_content).map_err(|_| invalid_config())?;
    if next_content == content {
        return Ok(());
    }
    write_text_file(config_path, &next_content)
}

pub(super) fn build_codex_hook_block(
    running_script_path: &Path,
    status_script_path: &Path,
    async_session_start: bool,
) -> String {
    let submit_command = agent_running_command(running_script_path, "codex");
    let stop_command = agent_status_command(status_script_path, "codex", "completed");
    // Looking up the agent's process takes about a second. Codex 0.148 and later run the start
    // record in the background (`async_session_start`, codex_version.rs); older ones would skip
    // an `async` hook, so there it delays the first turn, once per session.
    let session_start_async = if async_session_start { "\nasync = true" } else { "" };
    let session_script_path = status_script_path.with_file_name(AGENT_SESSION_SCRIPT_FILE_NAME);
    let session_start_command = agent_status_command(&session_script_path, "codex", "start");
    let session_end_command = agent_status_command(&session_script_path, "codex", "end");
    // Makes no decision, so Codex goes on to its normal approval prompt.
    let permission_command = agent_running_command_with(running_script_path, "codex", AGENT_RUNNING_NOTIFICATION_ARG);
    // Holds the request for the island's card (roadmap B6 2.2): Codex has no HTTP hooks, so a
    // script forwards it. It reads the endpoint's address itself and answers nothing (back to the
    // terminal prompt) while the island is closed or approving there is off.
    let approval_script_path = status_script_path.with_file_name(AGENT_APPROVAL_SCRIPT_FILE_NAME);
    let approval_command = agent_status_command(&approval_script_path, "codex", "permission");

    format!(
        r#"{begin}

[[hooks.UserPromptSubmit]]
[[hooks.UserPromptSubmit.hooks]]
type = "command"
command = {submit_command}
command_windows = {submit_command}
timeout = 1
statusMessage = "Updating Fly Island agent status"

[[hooks.Stop]]
[[hooks.Stop.hooks]]
type = "command"
command = {stop_command}
command_windows = {stop_command}
timeout = 5
statusMessage = "Updating Fly Island agent status"

[[hooks.SessionStart]]
[[hooks.SessionStart.hooks]]
type = "command"
command = {session_start_command}
command_windows = {session_start_command}
timeout = 15{session_start_async}

[[hooks.SessionEnd]]
[[hooks.SessionEnd.hooks]]
type = "command"
command = {session_end_command}
command_windows = {session_end_command}
timeout = 5

[[hooks.PermissionRequest]]
[[hooks.PermissionRequest.hooks]]
type = "command"
command = {permission_command}
command_windows = {permission_command}
timeout = 2

[[hooks.PermissionRequest.hooks]]
type = "command"
command = {approval_command}
command_windows = {approval_command}
timeout = {approval_timeout}

{end}"#,
        begin = FLY_ISLAND_AGENT_HOOK_BLOCK_BEGIN,
        end = FLY_ISLAND_AGENT_HOOK_BLOCK_END,
        submit_command = toml_basic_string(&submit_command),
        stop_command = toml_basic_string(&stop_command),
        session_start_command = toml_basic_string(&session_start_command),
        session_end_command = toml_basic_string(&session_end_command),
        permission_command = toml_basic_string(&permission_command),
        approval_command = toml_basic_string(&approval_command),
        approval_timeout = APPROVAL_HOOK_TIMEOUT_SECONDS,
    )
}

// An event and its children need not be adjacent in TOML. Use their parsed relationship,
// then splice only declarations out of the original text, leaving comments and user tables.
pub(super) fn remove_managed_codex_hook_block(content: &str) -> Option<String> {
    let doc = Document::parse(content).ok()?;
    let mut remove = Vec::new();
    if let Some(hooks) = doc.get("hooks").and_then(Item::as_table) {
        for (_, item) in hooks {
            let Some(events) = item.as_array_of_tables() else { continue };
            for event in events {
                collect_managed_declarations(event, &mut remove)?;
            }
        }
    }

    // A line identical to a marker can also appear inside a multiline TOML string.
    let mut values = ValueSpans::default();
    values.visit_table(doc.as_table());
    let mut offset = 0;
    for line in content.split_inclusive('\n') {
        let trimmed = line.trim();
        if trimmed.starts_with('#')
            && matches!(
                legacy_migration::normalize_hook_text(trimmed).as_str(),
                FLY_ISLAND_AGENT_HOOK_BLOCK_BEGIN | FLY_ISLAND_AGENT_HOOK_BLOCK_END
            )
            && !values.0.iter().any(|span| span.contains(&offset))
        {
            remove.push(offset..offset + line.len());
        }
        offset += line.len();
    }

    remove.sort_unstable_by_key(|span| span.start);
    let mut next = String::with_capacity(content.len());
    let mut cursor = 0;
    for span in remove {
        next.push_str(content.get(cursor..span.start)?);
        cursor = span.end;
        if let Some(rest) = content.get(cursor..)?.split_inclusive('\n').next() {
            if rest.trim().is_empty() {
                cursor += rest.len();
            }
        }
    }
    next.push_str(content.get(cursor..)?);
    let cleaned = Document::parse(&next).ok()?;
    // Inline arrays and custom representations can be valid TOML but unsafe to splice.
    // Never report success or append another copy while an old command is still present.
    (!has_managed_command(cleaned.as_table())).then_some(next)
}

pub(super) fn may_have_codex_hooks(content: &str) -> bool {
    match Document::parse(content) {
        Ok(doc) => has_managed_command(doc.as_table()),
        // Never use a text match to delete anything. It only flags a possible leftover.
        Err(_) => content.lines().any(|line| {
            !line.trim_start().starts_with('#') && legacy_migration::contains_managed_hook_signature(line)
        }),
    }
}

fn has_managed_command(root: &Table) -> bool {
    has_matching_command(root, false)
}

pub(super) fn has_legacy_command(content: &str) -> bool {
    match Document::parse(content) {
        Ok(doc) => has_matching_command(doc.as_table(), true),
        Err(_) => may_have_codex_hooks(content),
    }
}

fn has_matching_command(root: &Table, legacy_only: bool) -> bool {
    let mut remaining = ManagedCommand { found: false, legacy_only };
    if let Some(hooks) = root.get("hooks") {
        remaining.visit_item(hooks);
    }
    remaining.found
}

struct ManagedCommand {
    found: bool,
    legacy_only: bool,
}

impl<'doc> Visit<'doc> for ManagedCommand {
    fn visit_table_like_kv(&mut self, key: &'doc str, item: &'doc Item) {
        if matches!(key, "command" | "command_windows")
            && item.as_str().is_some_and(|command| {
                (!self.legacy_only || legacy_migration::contains_legacy_hook_signature(command))
                    && managed_command(command) != Some(false)
            })
        {
            self.found = true;
        }
        self.visit_item(item);
    }
}

/// Only the invocation forms the installer wrote are safe to remove. A script
/// mentioned by a user command (for example, echo or an audit tool) is just data.
/// An edited shell invocation may still run the approval script, so fail closed.
fn managed_command(command: &str) -> Option<bool> {
    let command = legacy_migration::normalize_hook_text(&command.trim().to_ascii_lowercase());
    let scripts = [
        AGENT_RUNNING_SCRIPT_FILE_NAME, AGENT_STATUS_SCRIPT_FILE_NAME,
        AGENT_SESSION_SCRIPT_FILE_NAME, AGENT_APPROVAL_SCRIPT_FILE_NAME,
    ];
    if scripts.contains(&command.as_str()) {
        return Some(true);
    }
    if !scripts.iter().any(|name| command.contains(name)) {
        return Some(false);
    }
    if let Some(rest) = command.strip_prefix("cmd.exe /d /s /c \"\"") {
        let (path, args) = rest.split_once('"')?;
        return (Path::new(path).file_name()? == AGENT_RUNNING_SCRIPT_FILE_NAME
            && matches!(args, " codex\"" | " codex notification\"" | " codex capture\"" | " codex session\""))
            .then_some(true);
    }
    if let Some(rest) = command.strip_prefix("powershell.exe -noprofile -executionpolicy bypass -file \"") {
        let (path, args) = rest.split_once('"')?;
        return matches!(
            (Path::new(path).file_name()?.to_str()?, args),
            (AGENT_STATUS_SCRIPT_FILE_NAME, " codex completed" | " codex failed")
                | (AGENT_SESSION_SCRIPT_FILE_NAME, " codex start" | " codex end")
                | (AGENT_APPROVAL_SCRIPT_FILE_NAME, " codex permission")
        ).then_some(true);
    }
    let executable = command.split_ascii_whitespace().next()?;
    if matches!(executable, "cmd.exe" | "cmd" | "powershell.exe" | "powershell" | "pwsh.exe" | "pwsh")
        || scripts.iter().any(|name| executable.trim_matches('"').ends_with(name))
    {
        return None;
    }
    Some(false)
}

#[derive(Default)]
struct ValueSpans(Vec<Range<usize>>);

impl<'doc> Visit<'doc> for ValueSpans {
    fn visit_value(&mut self, value: &'doc toml_edit::Value) {
        self.0.extend(value.span());
    }
}

fn collect_managed_declarations(event: &Table, remove: &mut Vec<Range<usize>>) -> Option<()> {
    let Some(children) = event.get("hooks").and_then(Item::as_array_of_tables) else {
        return Some(());
    };
    let mut removed = 0;
    for child in children {
        let mut managed = 0;
        let mut present = 0;
        for command in ["command", "command_windows"].into_iter().filter_map(|key| child.get(key)) {
            present += 1;
            if managed_command(command.as_str()?)? {
                managed += 1;
            }
        }
        if managed == 0 {
            continue;
        }
        // A user command sharing this entry, or an unexpected nested table, is ambiguous.
        if managed != present
            || child.get("type").is_some_and(|kind| kind.as_str() != Some("command"))
            || child.get("statusMessage").is_some_and(|message| {
                !message.as_str().is_some_and(legacy_migration::is_hook_status_message)
            })
        {
            return None;
        }
        remove.push(child.span()?);
        for (key, item) in child {
            if !matches!(key, "type" | "command" | "command_windows" | "timeout" | "async" | "statusMessage") {
                return None;
            }
            let value = item.as_value()?;
            if value.is_array() || value.is_inline_table() {
                return None;
            }
            remove.push(child.key(key)?.span()?.start..value.span()?.end);
        }
        removed += 1;
    }
    if removed > 0 && removed == children.len() {
        if event.len() != 1 {
            return None;
        }
        remove.push(event.span()?);
    }
    Some(())
}

pub(super) fn agent_running_command(script_path: &Path, provider: &str) -> String {
    format!(
        "cmd.exe /d /s /c \"\"{}\" {}\"",
        script_path.to_string_lossy(),
        provider
    )
}

/// `agent_running_command` with a second argument, such as `notification`.
pub(super) fn agent_running_command_with(script_path: &Path, provider: &str, arg: &str) -> String {
    format!(
        "cmd.exe /d /s /c \"\"{}\" {} {}\"",
        script_path.to_string_lossy(),
        provider,
        arg
    )
}

pub(super) fn agent_status_command(script_path: &Path, provider: &str, phase: &str) -> String {
    format!(
        "powershell.exe -NoProfile -ExecutionPolicy Bypass -File \"{}\" {} {}",
        script_path.to_string_lossy(),
        provider,
        phase
    )
}

pub(super) fn toml_basic_string(value: &str) -> String {
    serde_json::to_string(value).unwrap_or_else(|_| "\"\"".to_string())
}

#[cfg(test)]
#[path = "codex_hooks_tests.rs"]
mod tests;
