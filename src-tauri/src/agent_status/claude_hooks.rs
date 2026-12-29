//! Managed hook entries in the Claude Code `settings.json`.

use serde_json::{json, Map, Value};
use crate::legacy_migration;
use std::{fs, path::Path};

use super::{
    write_text_file, AGENT_RUNNING_NOTIFICATION_ARG, AGENT_RUNNING_SCRIPT_FILE_NAME,
    AGENT_SESSION_SCRIPT_FILE_NAME, AGENT_STATUS_SCRIPT_FILE_NAME, FLY_ISLAND_AGENT_HOOK_SIGNATURE,
};

/// Where the approval hook posts (`agent_approval`), and the token it shows.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ApprovalHook {
    pub url: String,
    /// Where the AskUserQuestion hook posts (roadmap B6 phase 3); None installs no question hook.
    pub question_url: Option<String>,
    /// Where the activity hook posts (B6.2.7); None installs none.
    pub activity_url: Option<String>,
    pub token: String,
}

/// After these the session has moved on, so a card still waiting for it was answered in the
/// terminal (`agent_approval::decision::Activity`).
pub(super) const ACTIVITY_EVENTS: [&str; 6] = ["PostToolUse", "PostToolUseFailure", "PermissionDenied", "Stop", "SubagentStop", "UserPromptSubmit"];

/// The island waits up to 120 s for the user (`agent_approval::WAIT_LIMIT`); the hook waits
/// longer, so the island hands the request back before Claude Code gives up on it.
pub(super) const APPROVAL_HOOK_TIMEOUT_SECONDS: i64 = 150;

/// Marks the approval hook as the island's: an HTTP hook has no script path to carry the signature.
pub(super) const APPROVAL_HOOK_MARKER_HEADER: &str = "X-Fly-Island-Hook";

pub(super) fn install_claude_code_status_hooks(
    config_path: &Path,
    running_script_path: &Path,
    status_script_path: &Path,
    approval: Option<&ApprovalHook>,
) -> Result<(), String> {
    let content = match fs::read_to_string(config_path) {
        Ok(content) => content,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(error) => {
            return Err(format!(
                "Failed to read Claude Code settings.json {}: {error}",
                config_path.display()
            ));
        }
    };
    let mut config = if content.trim().is_empty() {
        json!({})
    } else {
        parse_settings(&content).map_err(|_| {
            format!("Cannot safely parse Claude Code settings.json {}.", config_path.display())
        })?
    };

    let Some(root) = config.as_object_mut() else {
        return Err(format!("Claude Code settings.json {} must contain a JSON object.", config_path.display()));
    };

    let hooks = root
        .entry("hooks")
        .or_insert_with(|| Value::Object(Map::new()))
        .as_object_mut()
        .ok_or_else(|| format!(
            "Claude Code settings.json {} has a non-object hooks field; refusing to overwrite it.",
            config_path.display()
        ))?;
    let entries = claude_code_installed_entries(running_script_path, status_script_path, approval);
    for (event, _) in &entries {
        if hooks.get(*event).is_some_and(|value| !value.is_array()) {
            return Err(format!(
                "Claude Code settings.json {} has a non-array hooks.{event} field; refusing to overwrite it.",
                config_path.display()
            ));
        }
    }
    if ambiguous_hooks(hooks) {
        return Err(format!("Cannot safely replace customized Claude Code hooks in {}.", config_path.display()));
    }
    install_claude_code_hook_events(hooks, entries);

    let json = serde_json::to_string_pretty(&config)
        .map_err(|error| format!("Failed to serialize Claude Code settings.json: {error}"))?;
    if json == content { Ok(()) } else { write_text_file(config_path, &json) }
}

/// Deserializing straight to Value silently keeps only the last copy of a key.
/// Check every object, including user settings outside the hook tables.
pub(super) fn parse_settings(content: &str) -> Result<Value, serde_json::Error> {
    use serde::de::{Deserialize, Deserializer, Error, MapAccess, SeqAccess, Visitor};
    struct Checked(Value);
    impl<'de> Deserialize<'de> for Checked {
        fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
            deserializer.deserialize_any(SettingsVisitor).map(Checked)
        }
    }
    struct SettingsVisitor;
    impl<'de> Visitor<'de> for SettingsVisitor {
        type Value = Value;
        fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str("JSON with unique object keys")
        }
        fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Value, A::Error> {
            let mut fields = Map::new();
            while let Some(key) = map.next_key::<String>()? {
                if fields.insert(key, map.next_value::<Checked>()?.0).is_some() {
                    return Err(A::Error::custom("duplicate setting"));
                }
            }
            Ok(Value::Object(fields))
        }
        fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Value, A::Error> {
            let mut list = Vec::new();
            while let Some(item) = seq.next_element::<Checked>()? {
                list.push(item.0);
            }
            Ok(Value::Array(list))
        }
        fn visit_unit<E>(self) -> Result<Value, E> { Ok(Value::Null) }
        fn visit_str<E>(self, v: &str) -> Result<Value, E> { Ok(v.into()) }
        fn visit_bool<E>(self, v: bool) -> Result<Value, E> { Ok(v.into()) }
        fn visit_i64<E>(self, v: i64) -> Result<Value, E> { Ok(v.into()) }
        fn visit_u64<E>(self, v: u64) -> Result<Value, E> { Ok(v.into()) }
        fn visit_f64<E>(self, v: f64) -> Result<Value, E> { Ok(v.into()) }
    }
    serde_json::from_str::<Checked>(content).map(|checked| checked.0)
}

/// Notifications that mean the session waits for the user mid-turn: a tool permission prompt, an
/// MCP server asking for input, or an agent needing input. Matched against the notification type.
pub(super) const CLAUDE_CODE_WAITING_NOTIFICATIONS: &str =
    "permission_prompt|elicitation_dialog|agent_needs_input";

/// Every hook of the island's for Claude Code, by event name.
pub(super) fn claude_code_hook_entries(
    running_script_path: &Path,
    status_script_path: &Path,
) -> Vec<(&'static str, Value)> {
    let mut notification = claude_code_running_hook_entry(running_script_path);
    if let Some(args) = notification["hooks"][0]["args"].as_array_mut() {
        args.push(Value::String(AGENT_RUNNING_NOTIFICATION_ARG.to_string()));
    }
    if let Value::Object(object) = &mut notification {
        object.insert(
            "matcher".to_string(),
            Value::String(CLAUDE_CODE_WAITING_NOTIFICATIONS.to_string()),
        );
    }

    // PermissionRequest fires before every permission prompt: the surest sign the session waits.
    let mut permission = claude_code_running_hook_entry(running_script_path);
    if let Some(args) = permission["hooks"][0]["args"].as_array_mut() {
        args.push(Value::String(AGENT_RUNNING_NOTIFICATION_ARG.to_string()));
    }

    // PreCompact / PostCompact: the session is compacting its context (roadmap B3b). The same
    // input-saving call; it prints nothing, so it adds no instructions to the summary.
    let compaction = || {
        let mut entry = claude_code_running_hook_entry(running_script_path);
        if let Some(args) = entry["hooks"][0]["args"].as_array_mut() {
            args.push(Value::String(AGENT_RUNNING_NOTIFICATION_ARG.to_string()));
        }
        entry
    };

    let session_script_path = status_script_path.with_file_name(AGENT_SESSION_SCRIPT_FILE_NAME);
    // In the background: looking up the session's process takes about a second.
    let mut session_start = claude_code_session_hook_entry(&session_script_path, "start");
    if let Some(hook) = session_start["hooks"][0].as_object_mut() {
        hook.insert("async".to_string(), Value::Bool(true));
    }

    // In the background: it only clears the marker, and a foreground subagent need not wait for it.
    let mut subagent_stop = claude_code_status_hook_entry(status_script_path, "completed");
    if let Some(hook) = subagent_stop["hooks"][0].as_object_mut() {
        hook.insert("async".to_string(), Value::Bool(true));
    }

    vec![
        ("SessionStart", session_start),
        ("SessionEnd", claude_code_session_hook_entry(&session_script_path, "end")),
        ("PermissionRequest", permission),
        (
            "UserPromptSubmit",
            claude_code_running_hook_entry(running_script_path),
        ),
        (
            "PreToolUse",
            claude_code_match_all_hook_entry(claude_code_running_hook_entry(running_script_path)),
        ),
        ("Notification", notification),
        ("PreCompact", compaction()),
        ("PostCompact", compaction()),
        (
            "Stop",
            claude_code_status_hook_entry(status_script_path, "completed"),
        ),
        (
            "StopFailure",
            claude_code_status_hook_entry(status_script_path, "failed"),
        ),
        // A background subagent's tool calls rewrite the running marker after the turn's Stop;
        // without this the marker outlived the subagent by ten minutes and held the island open.
        // A foreground subagent ending mid-turn clears it too, and the next tool call sets it again.
        ("SubagentStop", subagent_stop),
    ]
}

/// What Install/Repair writes: the status hooks, and the approval hooks when the island's endpoint
/// runs. They sit beside the status hooks of the same events (`PermissionRequest`, `PreToolUse`)
/// as separate entries; Claude Code runs them side by side.
pub(super) fn claude_code_installed_entries(
    running_script_path: &Path,
    status_script_path: &Path,
    approval: Option<&ApprovalHook>,
) -> Vec<(&'static str, Value)> {
    let mut entries = claude_code_hook_entries(running_script_path, status_script_path);
    if let Some(approval) = approval {
        entries.push(("PermissionRequest", claude_code_http_hook_entry(&approval.url, &approval.token, "approval")));
        if let Some(question_url) = &approval.question_url {
            let mut question = claude_code_http_hook_entry(question_url, &approval.token, "question");
            if let Value::Object(object) = &mut question {
                object.insert("matcher".to_string(), Value::String("AskUserQuestion".to_string()));
            }
            entries.push(("PreToolUse", question));
        }
        if let Some(activity_url) = &approval.activity_url {
            for event_name in ACTIVITY_EVENTS {
                entries.push((event_name, claude_code_activity_hook_entry(activity_url, &approval.token)));
            }
        }
    }
    entries
}

/// Tells the island the session moved on (B6.2.7). A command hook in the background rather than
/// an HTTP hook: it runs after every tool call, and with the island closed Windows takes about 2 s
/// to refuse a local connection, which Claude Code would otherwise wait for. curl.exe ships with
/// Windows 10 and 11; it sends the hook's stdin as the body and prints nothing.
fn claude_code_activity_hook_entry(url: &str, token: &str) -> Value {
    let args = [
        "-s",
        "-o",
        "NUL",
        "--connect-timeout",
        "1",
        "-m",
        "5",
        "-H",
        &format!("Authorization: Bearer {token}"),
        "-H",
        "Content-Type: application/json",
        "-H",
        &format!("{APPROVAL_HOOK_MARKER_HEADER}: {FLY_ISLAND_AGENT_HOOK_SIGNATURE}activity"),
        "--data-binary",
        "@-",
        url,
    ];
    let mut entry = claude_code_hook_entry("curl.exe", args.iter().map(|arg| arg.to_string()).collect(), 10);
    if let Some(hook) = entry["hooks"][0].as_object_mut() {
        hook.insert("async".to_string(), Value::Bool(true));
    }
    entry
}

/// An HTTP hook that holds a request for the island's card (roadmap B6 phases 2 and 3).
fn claude_code_http_hook_entry(url: &str, token: &str, marker: &str) -> Value {
    json!({
        "hooks": [
            {
                "type": "http",
                "url": url,
                "headers": {
                    "Authorization": format!("Bearer {token}"),
                    APPROVAL_HOOK_MARKER_HEADER: format!("{FLY_ISLAND_AGENT_HOOK_SIGNATURE}{marker}"),
                },
                "timeout": APPROVAL_HOOK_TIMEOUT_SECONDS
            }
        ]
    })
}

/// Adds `entries` under their events, after dropping the island's hooks already there. Each event
/// is cleared once, so an event with two entries (PermissionRequest) keeps both.
pub(super) fn install_claude_code_hook_events(
    hooks: &mut Map<String, Value>,
    entries: Vec<(&'static str, Value)>,
) {
    let mut cleared: Vec<&str> = Vec::new();
    for (event_name, entry) in entries {
        if !cleared.contains(&event_name) {
            cleared.push(event_name);
            let kept = unmanaged_entries(hooks, event_name);
            hooks.insert(event_name.to_string(), Value::Array(kept));
        }
        if let Some(Value::Array(list)) = hooks.get_mut(event_name) {
            list.push(entry);
        }
    }
    // The island's hooks under events this install no longer writes (the approval and activity hooks
    // when the endpoint is not running): dropped, and the event too when nothing is left.
    let others: Vec<String> = hooks.keys().filter(|name| !cleared.contains(&name.as_str())).cloned().collect();
    for event_name in others {
        if !matches!(hooks.get(&event_name), Some(Value::Array(list)) if list.iter().any(value_contains_fly_island_hook_signature)) {
            continue;
        }
        let kept = unmanaged_entries(hooks, &event_name);
        if !kept.is_empty() {
            hooks.insert(event_name, Value::Array(kept));
        }
    }
}

/// The user's own entries of `event_name`, taken out of `hooks`.
fn unmanaged_entries(hooks: &mut Map<String, Value>, event_name: &str) -> Vec<Value> {
    hooks
        .remove(event_name)
        .and_then(|value| match value {
            Value::Array(entries) => Some(entries),
            _ => None,
        })
        .unwrap_or_default()
        .into_iter()
        .filter_map(remove_managed_claude_code_hooks)
        .collect()
}

pub(super) fn remove_managed_claude_code_hooks(mut entry: Value) -> Option<Value> {
    let Value::Object(entry_object) = &mut entry else {
        return Some(entry);
    };

    let Some(hooks_value) = entry_object.get_mut("hooks") else {
        return Some(entry);
    };

    let Value::Array(hooks) = hooks_value else {
        return Some(entry);
    };

    if hooks.is_empty() {
        return Some(entry);
    }
    hooks.retain(|hook| managed_child(hook) != Some(true));
    if hooks.is_empty() {
        None
    } else {
        Some(entry)
    }
}

fn script_name(path: &str) -> Option<String> {
    let name = Path::new(path).file_name()?.to_str()?;
    Some(legacy_migration::normalize_hook_text(&name.to_ascii_lowercase()))
}

fn local_endpoint(url: &str) -> Option<&str> {
    let (port, path) = url.strip_prefix("http://127.0.0.1:")?.split_once('/')?;
    port.parse::<u16>().ok()?;
    match path {
        "claude/permission-request" => Some("approval"),
        "claude/ask-user-question" => Some("question"),
        "claude/activity" => Some("activity"),
        _ => None,
    }
}

fn marker_matches(value: &str, kind: &str) -> bool {
    legacy_migration::normalize_hook_text(&value.trim().to_ascii_lowercase())
        == format!("{FLY_ISLAND_AGENT_HOOK_SIGNATURE}{kind}")
}

// Some(false) belongs to the user. None is a possible invocation with custom
// details: installing beside it could duplicate an approval, removing it loses data.
fn managed_child(hook: &Value) -> Option<bool> {
    let fields = hook.as_object()?;
    let endpoint = hook["url"].as_str().and_then(local_endpoint);
    let headers = hook["headers"].as_object();
    let mut markers = headers.into_iter().flatten()
        .filter(|(name, _)| legacy_migration::is_hook_header(name));
    let marker = markers.next();
    let claimed = marker.is_some_and(|(_, value)| value.as_str().is_some_and(|v| {
        ["approval", "question", "activity"].iter().any(|kind| marker_matches(v, kind))
    }));
    if claimed || endpoint.is_some() {
        let kind = endpoint?;
        let (_, value) = marker?;
        if markers.next().is_some() || !marker_matches(value.as_str()?, kind)
            || hook["type"] != "http" || kind == "activity" || headers?.len() > 2
            || fields.get("timeout").is_some_and(|v| !v.is_number())
            || fields.keys().any(|key| !matches!(key.as_str(), "type" | "headers" | "url" | "timeout"))
            || headers?.iter().any(|(name, value)| {
                !(legacy_migration::is_hook_header(name)
                    || (name.eq_ignore_ascii_case("Authorization") && value.as_str().is_some_and(|v| v.starts_with("Bearer "))))
            })
        {
            return None;
        }
        return Some(true);
    }
    let Some(command) = hook["command"].as_str() else { return Some(false) };
    let command = legacy_migration::normalize_hook_text(&command.trim().to_ascii_lowercase());
    let args = hook["args"].as_array().map(Vec::as_slice).unwrap_or_default();
    let ours = match command.as_str() {
        AGENT_RUNNING_SCRIPT_FILE_NAME | AGENT_STATUS_SCRIPT_FILE_NAME | AGENT_SESSION_SCRIPT_FILE_NAME => {
            if fields.contains_key("args") { return None; }
            true
        }
        "cmd.exe" | "powershell.exe" | "curl.exe" => {
            let args = args.iter().map(Value::as_str).collect::<Option<Vec<_>>>()?;
            match (command.as_str(), args.as_slice()) {
                ("cmd.exe", ["/d", "/c", path, "claudeCode"] |
                    ["/d", "/c", path, "claudeCode", "notification" | "session" | "capture"]) =>
                    script_name(path).as_deref() == Some(AGENT_RUNNING_SCRIPT_FILE_NAME),
                ("cmd.exe", ["/d", "/s", "/c", arg]) => {
                    let path = arg.strip_prefix('"').and_then(|s| s.strip_suffix("\" claudeCode"));
                    path.and_then(script_name).as_deref() == Some(AGENT_RUNNING_SCRIPT_FILE_NAME)
                }
                ("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path, "claudeCode", phase]) =>
                    matches!((script_name(path).as_deref(), *phase),
                        (Some(AGENT_STATUS_SCRIPT_FILE_NAME), "completed" | "failed")
                            | (Some(AGENT_SESSION_SCRIPT_FILE_NAME), "start" | "end")),
                ("curl.exe", ["-s", "-o", "NUL", "--connect-timeout", "1", "-m", "5",
                    "-H", auth, "-H", "Content-Type: application/json", "-H", marker, "--data-binary", "@-", url]) => {
                    let Some((name, value)) = marker.split_once(':') else { return Some(false) };
                    legacy_migration::is_hook_header(name) && marker_matches(value, "activity")
                        && auth.starts_with("Authorization: Bearer ") && local_endpoint(url) == Some("activity")
                }
                _ => false,
            }
        }
        _ => false,
    };
    if !ours {
        return Some(false);
    }
    if fields.get("type").is_some_and(|kind| kind != "command")
        || fields.get("timeout").is_some_and(|v| !v.is_number())
        || fields.get("async").is_some_and(|v| !v.is_boolean())
        || fields.keys().any(|key| !matches!(key.as_str(), "type" | "command" | "args" | "timeout" | "async"))
    {
        return None;
    }
    Some(true)
}

pub(super) fn value_contains_fly_island_hook_signature(value: &Value) -> bool {
    if let Some(children) = value.get("hooks").and_then(Value::as_array) {
        children.iter().any(|child| managed_child(child) == Some(true))
    } else {
        managed_child(value) == Some(true)
    }
}

pub(super) fn managed_hook_count(hooks: &Map<String, Value>, legacy_only: bool) -> usize {
    hooks.values().filter_map(Value::as_array).flatten()
        .filter_map(|entry| entry.get("hooks")?.as_array()).flatten()
        .filter(|child| managed_child(child) == Some(true)
            && (!legacy_only || legacy_migration::contains_legacy_hook_signature(&child.to_string())))
        .count()
}

pub(super) fn ambiguous_hooks(hooks: &Map<String, Value>) -> bool {
    for value in hooks.values() {
        let Some(entries) = value.as_array() else { return true };
        for entry in entries {
            let Some(fields) = entry.as_object() else { return true };
            let Some(children) = entry.get("hooks").and_then(Value::as_array) else { return true };
            let mut managed = 0;
            for child in children {
                let Some(ours) = managed_child(child) else { return true };
                if ours { managed += 1; }
            }
            // A mixed group keeps its matcher and metadata with the user's remaining hooks.
            if managed > 0 && managed == children.len() && (fields.keys().any(|k| !matches!(k.as_str(), "matcher" | "hooks"))
                || fields.get("matcher").is_some_and(|matcher| !matches!(matcher.as_str(),
                    Some("*" | "AskUserQuestion" | CLAUDE_CODE_WAITING_NOTIFICATIONS))))
            {
                return true;
            }
        }
    }
    false
}

pub(super) fn claude_code_match_all_hook_entry(mut entry: Value) -> Value {
    if let Value::Object(object) = &mut entry {
        object.insert("matcher".to_string(), Value::String("*".to_string()));
    }

    entry
}

pub(super) fn claude_code_running_hook_entry(script_path: &Path) -> Value {
    // Claude Code spawns `args` with MSVC-style escaping, which turns embedded
    // quotes into `\"` that cmd.exe cannot parse. Pass the path as its own
    // argument and let the spawner add plain quotes only when it needs them.
    let args = vec![
        "/d".to_string(),
        "/c".to_string(),
        script_path.to_string_lossy().to_string(),
        "claudeCode".to_string(),
    ];
    claude_code_hook_entry("cmd.exe", args, 1)
}

pub(super) fn claude_code_status_hook_entry(script_path: &Path, phase: &str) -> Value {
    claude_code_hook_entry(
        "powershell.exe",
        vec![
            "-NoProfile".to_string(),
            "-ExecutionPolicy".to_string(),
            "Bypass".to_string(),
            "-File".to_string(),
            script_path.to_string_lossy().to_string(),
            "claudeCode".to_string(),
            phase.to_string(),
        ],
        5,
    )
}

/// The session script (fly-island-agent-session.ps1) for SessionStart (`start`) or SessionEnd (`end`).
pub(super) fn claude_code_session_hook_entry(script_path: &Path, event: &str) -> Value {
    claude_code_hook_entry(
        "powershell.exe",
        vec![
            "-NoProfile".to_string(),
            "-ExecutionPolicy".to_string(),
            "Bypass".to_string(),
            "-File".to_string(),
            script_path.to_string_lossy().to_string(),
            "claudeCode".to_string(),
            event.to_string(),
        ],
        15,
    )
}

pub(super) fn claude_code_hook_entry(command: &str, args: Vec<String>, timeout: i64) -> Value {
    json!({
        "hooks": [
            {
                "type": "command",
                "command": command,
                "args": args,
                "timeout": timeout
            }
        ]
    })
}

#[cfg(test)]
#[path = "claude_hooks_tests.rs"]
mod tests;
