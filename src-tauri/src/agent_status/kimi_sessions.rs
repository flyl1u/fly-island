//! Kimi Code sessions, read from the event log it keeps per session. Two layouts are read:
//!
//! - Kimi Code (`$KIMI_CODE_HOME`, else `~/.kimi-code`): one log per agent at
//!   `sessions/<workspace id>/<session id>/agents/<agent id>/wire.jsonl`; the main agent's is
//!   `agents/main`. Each line is `{"type": ..., ...payload, "time": milliseconds}`: a turn runs
//!   from `turn.prompt` to `turn.ended`, and an `interaction.request` (an approval or a question)
//!   without its `interaction.resolved` waits on the user. `state.json` holds the title, the
//!   working folder and the archived flag.
//! - The older Kimi CLI (`$KIMI_SHARE_DIR`, else `~/.kimi`): the log is
//!   `sessions/<folder hash>/<session id>/wire.jsonl`. Each line is
//!   `{"timestamp": seconds, "message": {"type": ..., "payload": {...}}}`: a turn runs from
//!   `TurnBegin` to `TurnEnd`, and an `ApprovalRequest` or `QuestionRequest` without its response
//!   waits on the user. Older installs keep using it, and `kimi migrate` copies its sessions
//!   into Kimi Code.
//!
//! Unknown lines are skipped.

use std::{collections::{HashMap, HashSet}, env, fs::{self, File}, io::{Read, Seek, SeekFrom}, path::{Path, PathBuf}};

use serde_json::Value;

use super::{markers::AGENT_RUNNING_STALE_AFTER_MS, session_host::SessionHost, sessions::AgentSessionSummary,
    snapshot::system_time_to_unix_millis, title::{folder_title, shorten}};

const TAIL_BYTES: u64 = 256 * 1024;
const HEAD_BYTES: u64 = 64 * 1024;
const MAX_SESSIONS: usize = 12;

fn share_dir(home: &Path) -> PathBuf {
    env::var_os("KIMI_SHARE_DIR").map(PathBuf::from).unwrap_or_else(|| home.join(".kimi"))
}

/// Kimi Code takes `KIMI_CODE_HOME` as written, with no `~` expansion.
fn code_home(home: &Path) -> PathBuf {
    env::var_os("KIMI_CODE_HOME").filter(|dir| !dir.is_empty()).map(PathBuf::from).unwrap_or_else(|| home.join(".kimi-code"))
}

/// Where a session folder keeps the log of its main agent.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Layout {
    /// Kimi Code: `<session>/agents/main/wire.jsonl`.
    Code,
    /// Kimi CLI: `<session>/wire.jsonl`.
    Cli,
}

impl Layout {
    fn log(self, session: &Path) -> PathBuf {
        match self {
            Layout::Code => session.join("agents").join("main").join("wire.jsonl"),
            Layout::Cli => session.join("wire.jsonl"),
        }
    }
}

fn read_range(path: &Path, from_end: bool, limit: u64) -> Option<String> {
    let mut file = File::open(path).ok()?;
    let len = file.metadata().ok()?.len();
    let start = if from_end { len.saturating_sub(limit) } else { 0 };
    file.seek(SeekFrom::Start(start)).ok()?;
    let mut bytes = Vec::new();
    file.take(limit).read_to_end(&mut bytes).ok()?;
    if start > 0 {
        let newline = bytes.iter().position(|&byte| byte == b'\n')?;
        bytes.drain(..=newline);
    }
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

/// A prompt is text or a list of content parts; only the text parts are kept.
fn user_text(input: &Value) -> Option<String> {
    let text = match input {
        Value::String(text) => text.clone(),
        Value::Array(parts) => parts.iter().filter_map(|part| part["text"].as_str()).collect::<Vec<_>>().join(" "),
        _ => return None,
    };
    shorten(text.trim(), 80)
}

#[derive(Debug, Default, PartialEq)]
struct Turn {
    in_turn: bool,
    waiting: bool,
    prompt: Option<String>,
    prompt_at: Option<i64>,
    /// When the user last typed a prompt; a turn Kimi Code starts on its own (a cron job, a
    /// hook result, a retry) moves `prompt_at` but not this.
    owner_prompt_at: Option<i64>,
    reply: Option<String>,
    newest_at: Option<i64>,
    context_tokens: Option<u64>,
}

fn read_turn(log: &str) -> Turn {
    let mut turn = Turn::default();
    let mut pending: HashSet<String> = HashSet::new();
    let mut reply = String::new();
    for line in log.lines() {
        let Ok(record) = serde_json::from_str::<Value>(line) else { continue };
        let Some(kind) = record["message"]["type"].as_str() else {
            read_code_record(&record, &mut turn, &mut pending, &mut reply);
            continue;
        };
        let payload = &record["message"]["payload"];
        let at = record["timestamp"].as_f64().map(|seconds| (seconds * 1000.0) as i64);
        turn.newest_at = at.or(turn.newest_at);
        let id = |key: &str| payload[key].as_str().map(str::to_string);
        match kind {
            "TurnBegin" => {
                turn.in_turn = true;
                turn.prompt = user_text(&payload["user_input"]);
                turn.prompt_at = at;
                turn.owner_prompt_at = at;
                turn.reply = None;
                reply.clear();
                pending.clear();
            }
            "TurnEnd" | "StepInterrupted" => { turn.in_turn = false; pending.clear(); }
            // Each step's text replaces the last: the final step's is the answer.
            "StepBegin" => reply.clear(),
            "TextPart" => reply.push_str(payload["text"].as_str().unwrap_or_default()),
            "ApprovalRequest" | "QuestionRequest" => pending.extend(id("id")),
            "ApprovalResponse" | "ApprovalRequestResolved" | "QuestionResponse" => { id("request_id").map(|id| pending.remove(&id)); }
            "StatusUpdate" => turn.context_tokens = payload["context_tokens"].as_u64().or(turn.context_tokens),
            _ => {}
        }
        if !reply.trim().is_empty() {
            turn.reply = shorten(reply.trim(), 200);
        }
    }
    turn.waiting = turn.in_turn && !pending.is_empty();
    turn
}

/// One Kimi Code record (`{"type": ..., ...payload, "time": ms}`), folded into the turn the same
/// way as its Kimi CLI counterpart.
fn read_code_record(record: &Value, turn: &mut Turn, pending: &mut HashSet<String>, reply: &mut String) {
    let Some(kind) = record["type"].as_str() else { return };
    if kind == "metadata" {
        return;
    }
    let at = record["time"].as_i64().or_else(|| record["time"].as_f64().map(|ms| ms as i64));
    turn.newest_at = at.or(turn.newest_at);
    match kind {
        "turn.prompt" => {
            turn.in_turn = true;
            // Reminders, skill expansions, cron jobs and the like also start turns; only a
            // prompt the user typed replaces the one shown.
            if matches!(record["origin"]["kind"].as_str(), None | Some("user")) {
                turn.prompt = user_text(&record["input"]);
                turn.owner_prompt_at = at;
            }
            turn.prompt_at = at;
            turn.reply = None;
            reply.clear();
            pending.clear();
        }
        "turn.ended" | "turn.step.interrupted" => { turn.in_turn = false; pending.clear(); }
        "interaction.request" => pending.extend(record["id"].as_str().map(str::to_string)),
        "interaction.resolved" => { record["id"].as_str().map(|id| pending.remove(id)); }
        "token_counting.measured" | "token_counting.rebased" => {
            turn.context_tokens = record["tokens"].as_u64().or(turn.context_tokens);
        }
        "context.append_loop_event" => {
            let event = &record["event"];
            match event["type"].as_str() {
                // Each step's text replaces the last: the final step's is the answer.
                Some("step.begin") => reply.clear(),
                Some("content.part") if event["part"]["type"] == "text" => {
                    reply.push_str(event["part"]["text"].as_str().unwrap_or_default());
                }
                _ => {}
            }
        }
        // Sessions copied from Kimi CLI by `kimi migrate` hold whole assistant messages instead.
        "context.append_message" if record["message"]["role"] == "assistant" => {
            reply.clear();
            let parts = record["message"]["content"].as_array().into_iter().flatten();
            for part in parts.filter(|part| part["type"] == "text") {
                reply.push_str(part["text"].as_str().unwrap_or_default());
            }
        }
        _ => {}
    }
    if !reply.trim().is_empty() {
        turn.reply = shorten(reply.trim(), 200);
    }
}

/// The first prompt of a session names it, unless the user renamed it (`state.json`).
fn title(dir: &Path, log: &Path) -> Option<String> {
    let state: Value = fs::read_to_string(dir.join("state.json")).ok().and_then(|text| serde_json::from_str(&text).ok()).unwrap_or(Value::Null);
    let named = state["custom_title"].as_str().or_else(|| state["title"].as_str()).map(str::trim);
    // "Untitled" (Kimi CLI) and "New Session" (Kimi Code) are the placeholders before a prompt.
    if let Some(title) = named.filter(|s| !s.is_empty() && *s != "Untitled" && *s != "New Session") {
        return shorten(title, 80);
    }
    read_range(log, false, HEAD_BYTES)?.lines().filter_map(|line| serde_json::from_str::<Value>(line).ok())
        .find_map(|record| {
            if record["message"]["type"] == "TurnBegin" {
                user_text(&record["message"]["payload"]["user_input"])
            } else if record["type"] == "turn.prompt" && matches!(record["origin"]["kind"].as_str(), None | Some("user")) {
                user_text(&record["input"])
            } else {
                None
            }
        })
}

/// Kimi Code keeps the session's working folder in `state.json`.
fn state_cwd(dir: &Path) -> Option<String> {
    let state: Value = fs::read_to_string(dir.join("state.json")).ok().and_then(|text| serde_json::from_str(&text).ok())?;
    state["cwd"].as_str().map(str::trim).filter(|cwd| !cwd.is_empty()).map(str::to_string)
}

fn archived(dir: &Path) -> bool {
    fs::read_to_string(dir.join("state.json")).ok().and_then(|text| serde_json::from_str::<Value>(&text).ok())
        .is_some_and(|state| state["archived"].as_bool() == Some(true))
}

/// Folders from `kimi.json`, by the session last run in each.
fn folders(share: &Path) -> HashMap<String, String> {
    let config: Value = fs::read_to_string(share.join("kimi.json")).ok().and_then(|text| serde_json::from_str(&text).ok()).unwrap_or(Value::Null);
    config["work_dirs"].as_array().into_iter().flatten().filter_map(|dir| {
        Some((dir["last_session_id"].as_str()?.to_string(), dir["path"].as_str()?.to_string()))
    }).collect()
}

fn summary(id: String, turn: Turn, modified: i64, title: Option<String>, cwd: Option<String>, now: i64) -> AgentSessionSummary {
    let updated_at = modified.max(turn.newest_at.unwrap_or(0));
    let phase = match (turn.in_turn, turn.waiting) {
        (true, true) => "waiting",
        (true, false) if now.saturating_sub(updated_at) > AGENT_RUNNING_STALE_AFTER_MS => "stale",
        (true, false) => "running",
        _ => "completed",
    };
    AgentSessionSummary {
        title: title.or_else(|| turn.prompt.clone()).or_else(|| cwd.as_deref().and_then(folder_title)),
        host: Some(SessionHost { name: "Kimi Code".to_string(), exe: None, kind: "terminal" }),
        turn_started_at: turn.prompt_at,
        owner_prompt_at: turn.owner_prompt_at,
        last_prompt: turn.prompt,
        last_message: turn.reply,
        context_tokens: turn.context_tokens,
        cwd, phase, updated_at,
        ..AgentSessionSummary::blank("kimiCode", id)
    }
}

/// Session folders under `<root>/sessions/<group>/`, with the time their main log last changed,
/// for those changed within the window.
fn recent_sessions(root: &Path, layout: Layout, now: i64, window_ms: i64) -> Vec<(i64, PathBuf, Layout)> {
    fs::read_dir(root.join("sessions")).into_iter().flatten().flatten()
        .flat_map(|folder| fs::read_dir(folder.path()).into_iter().flatten().flatten())
        .filter_map(|session| {
            let modified = fs::metadata(layout.log(&session.path())).ok()?.modified().ok().and_then(system_time_to_unix_millis)?;
            (now.saturating_sub(modified) <= window_ms).then_some((modified, session.path(), layout))
        }).collect()
}

pub(super) fn list_sessions(home: &Path, now: i64, window_ms: i64) -> Vec<AgentSessionSummary> {
    let share = share_dir(home);
    let mut logs = recent_sessions(&code_home(home), Layout::Code, now, window_ms);
    logs.extend(recent_sessions(&share, Layout::Cli, now, window_ms));
    logs.sort_by_key(|(modified, _, _)| std::cmp::Reverse(*modified));
    let folders = if logs.iter().any(|(_, _, layout)| *layout == Layout::Cli) { folders(&share) } else { HashMap::new() };
    logs.into_iter().filter(|(_, dir, _)| !archived(dir)).take(MAX_SESSIONS).filter_map(|(modified, dir, layout)| {
        let id = dir.file_name()?.to_str()?.to_string();
        let log = layout.log(&dir);
        let turn = read_turn(&read_range(&log, true, TAIL_BYTES)?);
        let cwd = match layout {
            Layout::Code => state_cwd(&dir),
            Layout::Cli => folders.get(&id).cloned(),
        };
        Some(summary(id, turn, modified, title(&dir, &log), cwd, now))
    }).collect()
}

#[cfg(test)]
#[path = "kimi_sessions_tests.rs"]
mod tests;
