//! Claude desktop app chats, the "local agent" side: every chat keeps a metadata file
//! `local-agent-mode-sessions/<space>/<profile>/local_<short>-<uuid>.json` (title, folders,
//! `lastActivityAt`, `cliSessionId`) and a Claude Code transcript
//! `<short>/.claude/projects/session/<cliSessionId>.jsonl` that the ordinary Claude tail parser
//! reads. The desktop app is not Claude Code's CLI: it runs its own `claude.exe` with that
//! per-chat transcript, so these sessions live outside `~/.claude/projects` and must be read
//! from the desktop data folder (Claude-3p for this build).
//!
//! Archived chats are left out. Unknown files and records are skipped, as everywhere else.

use std::{
    collections::{HashMap, HashSet},
    fs::{self, File},
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    sync::{Mutex, PoisonError},
    time::SystemTime,
};

use serde::Deserialize;

use super::{
    markers::AGENT_RUNNING_STALE_AFTER_MS,
    session_host::SessionHost,
    sessions::{parse_claude_tail, session_phase, AgentSessionSummary},
    snapshot::system_time_to_unix_millis,
    title::{folder_title, shorten},
};

const SESSIONS_DIR: &str = "local-agent-mode-sessions";
const TAIL_BYTES: u64 = 256 * 1024;
const MAX_META_BYTES: u64 = 512 * 1024;
const MAX_SESSIONS: usize = 12;

/// One chat's metadata; only the fields the list needs.
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Metadata {
    session_id: String,
    #[serde(default)]
    cli_session_id: Option<String>,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    cwd: Option<String>,
    #[serde(default)]
    last_activity_at: Option<i64>,
    #[serde(default)]
    is_archived: Option<bool>,
    #[serde(default)]
    initial_message: Option<String>,
    #[serde(default)]
    user_selected_folders: Vec<String>,
}

/// Where the desktop app may keep its data: `%LOCALAPPDATA%\Claude-3p` for this build, plus the
/// installer and Store locations conversation_link.rs already knows.
fn roots() -> Vec<PathBuf> {
    let mut roots: Vec<PathBuf> = super::conversation_link::claude_desktop_roots()
        .into_iter()
        .map(|root| root.join(SESSIONS_DIR))
        .filter(|root| root.is_dir())
        .collect();
    roots.sort();
    roots.dedup();
    roots
}

fn dirs(dir: &Path) -> Vec<PathBuf> {
    fs::read_dir(dir).into_iter().flatten().flatten().map(|entry| entry.path()).filter(|path| path.is_dir()).collect()
}

fn modified_ms(path: &Path) -> Option<i64> {
    fs::metadata(path).ok()?.modified().ok().and_then(system_time_to_unix_millis)
}

fn read_meta(path: &Path) -> Option<Metadata> {
    let mut text = String::new();
    File::open(path).ok()?.take(MAX_META_BYTES).read_to_string(&mut text).ok()?;
    serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()
}

struct CachedMeta {
    stamp: (u64, Option<SystemTime>),
    meta: Option<Metadata>,
}

static META: Mutex<Option<HashMap<PathBuf, CachedMeta>>> = Mutex::new(None);

fn cached_meta(path: &Path) -> Option<Metadata> {
    let metadata = fs::metadata(path).ok()?;
    let stamp = (metadata.len(), metadata.modified().ok());
    let mut cache = META.lock().unwrap_or_else(PoisonError::into_inner);
    let entries = cache.get_or_insert_with(HashMap::new);
    if let Some(cached) = entries.get(path).filter(|cached| cached.stamp == stamp) {
        return cached.meta.clone();
    }
    let parsed = read_meta(path);
    entries.insert(path.to_path_buf(), CachedMeta { stamp, meta: parsed.clone() });
    // Chats come and go; the cache only has to cover the ones inside the window.
    if entries.len() > 256 {
        entries.clear();
    }
    parsed
}

/// `local_<short>-<uuid>` -> the folder that holds the chat's transcript.
fn short_id(session_id: &str) -> Option<&str> {
    let rest = session_id.strip_prefix("local_")?;
    let short = rest.split('-').next()?;
    (!short.is_empty() && short.len() <= 16 && short.chars().all(|c| c.is_ascii_alphanumeric())).then_some(short)
}

/// The chat's transcript: the one named by `cliSessionId`, else the newest under the folder.
fn transcript(chat_dir: &Path, cli_session_id: Option<&str>) -> Option<(PathBuf, i64)> {
    let projects = chat_dir.join(".claude").join("projects");
    if let Some(cli) = cli_session_id {
        let named = projects.join("session").join(format!("{cli}.jsonl"));
        if named.is_file() {
            if let Some(modified) = modified_ms(&named) {
                return Some((named, modified));
            }
        }
    }
    let mut newest: Option<(i64, PathBuf)> = None;
    for project in dirs(&projects) {
        for entry in fs::read_dir(&project).into_iter().flatten().flatten() {
            let path = entry.path();
            if path.extension().is_none_or(|extension| extension != "jsonl") {
                continue;
            }
            let Some(modified) = modified_ms(&path) else { continue };
            if newest.as_ref().is_none_or(|(best, _)| modified > *best) {
                newest = Some((modified, path));
            }
        }
    }
    newest.map(|(modified, path)| (path, modified))
}

fn read_tail(path: &Path) -> Option<String> {
    let mut file = File::open(path).ok()?;
    let len = file.metadata().ok()?.len();
    let start = len.saturating_sub(TAIL_BYTES);
    file.seek(SeekFrom::Start(start)).ok()?;
    let mut bytes = Vec::new();
    file.take(TAIL_BYTES).read_to_end(&mut bytes).ok()?;
    if start > 0 {
        let newline = bytes.iter().position(|&byte| byte == b'\n')?;
        bytes.drain(..=newline);
    }
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

/// One chat, as far as the list is concerned.
fn summary(meta: &Metadata, updated_at: i64, tail: &str, now: i64) -> Option<AgentSessionSummary> {
    let parsed = parse_claude_tail(tail);
    let id = parsed.session_id.clone().unwrap_or_else(|| meta.session_id.clone());
    let cwd = meta.user_selected_folders.first().cloned().or_else(|| meta.cwd.clone());
    let title = meta
        .title
        .as_deref()
        .map(str::trim)
        .filter(|title| !title.is_empty())
        .and_then(|title| shorten(title, 80))
        .or_else(|| meta.initial_message.as_deref().and_then(|message| shorten(message, 80)))
        .or_else(|| parsed.title.clone())
        .or_else(|| cwd.as_deref().and_then(folder_title));
    Some(AgentSessionSummary {
        title,
        cwd,
        model: parsed.model.clone(),
        effort: parsed.effort.clone(),
        phase: session_phase(parsed.state, now.saturating_sub(updated_at), AGENT_RUNNING_STALE_AFTER_MS),
        last_message: parsed.last_message.clone(),
        reply_marker: parsed.reply_marker,
        reply_asks: parsed.reply_asks,
        updated_at,
        last_completed_at: parsed.last_completed_at,
        host: Some(SessionHost { name: "Claude".to_string(), exe: Some("claude.exe".to_string()), kind: "app" }),
        turn_started_at: parsed.turn_started_at,
        owner_prompt_at: parsed.owner_prompt_at,
        last_prompt: parsed.last_prompt.clone(),
        current_tool: parsed.current_tool.clone(),
        permission_mode: parsed.permission_mode,
        subagents: parsed.subagents,
        background_tasks: parsed.background_tasks,
        todos: parsed.todos.clone(),
        context_tokens: parsed.context_tokens,
        ..AgentSessionSummary::blank("claudeDesktop", id)
    })
}

pub(super) fn list_sessions(now: i64, window_ms: i64) -> Vec<AgentSessionSummary> {
    list_sessions_in(&roots(), now, window_ms)
}

fn list_sessions_in(roots: &[PathBuf], now: i64, window_ms: i64) -> Vec<AgentSessionSummary> {
    let mut found: Vec<(i64, AgentSessionSummary)> = Vec::new();
    for root in roots {
        for space in dirs(root) {
            for profile in dirs(&space) {
                let Ok(entries) = fs::read_dir(&profile) else { continue };
                for entry in entries.flatten() {
                    let name = entry.file_name().to_string_lossy().to_string();
                    if !name.starts_with("local_") || !name.ends_with(".json") {
                        continue;
                    }
                    let path = entry.path();
                    let Some(file_modified) = modified_ms(&path) else { continue };
                    if now.saturating_sub(file_modified) > window_ms {
                        continue;
                    }
                    let Some(meta) = cached_meta(&path) else { continue };
                    if meta.is_archived == Some(true) {
                        continue;
                    }
                    let Some(short) = short_id(&meta.session_id) else { continue };
                    let Some((transcript_path, transcript_modified)) = transcript(&profile.join(short), meta.cli_session_id.as_deref()) else {
                        continue;
                    };
                    if now.saturating_sub(transcript_modified.max(file_modified)) > window_ms {
                        continue;
                    }
                    let Some(tail) = read_tail(&transcript_path) else { continue };
                    let updated_at = transcript_modified
                        .max(file_modified)
                        .max(meta.last_activity_at.unwrap_or(0));
                    if let Some(session) = summary(&meta, updated_at, &tail, now) {
                        found.push((session.updated_at, session));
                    }
                }
            }
        }
    }
    found.sort_by_key(|(updated_at, _)| -updated_at);
    let mut seen: HashSet<String> = HashSet::new();
    found
        .into_iter()
        .map(|(_, session)| session)
        .filter(|session| seen.insert(session.session_id.clone()))
        .take(MAX_SESSIONS)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agent_status::local_agent_files::scratch::tempdir;
    use std::fs;

    fn chat(root: &Path, short: &str, cli: &str, meta: &str, transcript: &str) -> PathBuf {
        let sessions = root.join(SESSIONS_DIR).join("space").join("profile");
        fs::create_dir_all(sessions.join(short).join(".claude").join("projects").join("session")).unwrap();
        fs::write(sessions.join(format!("local_{short}-1111-2222.json")), meta).unwrap();
        fs::write(sessions.join(short).join(".claude").join("projects").join("session").join(format!("{cli}.jsonl")), transcript).unwrap();
        root.join(SESSIONS_DIR)
    }

    fn now() -> i64 {
        crate::agent_status::snapshot::current_unix_millis()
    }

    #[test]
    fn a_chat_is_listed_with_its_title_and_folder() {
        let dir = tempdir();
        let at = now();
        let meta = format!(
            r#"{{"sessionId": "local_abcd-1111-2222", "cliSessionId": "cli-1", "title": "Test chat", "lastActivityAt": {at}, "isArchived": false, "userSelectedFolders": ["D:\\proj"]}}"#
        );
        let transcript = concat!(
            r#"{"type": "user", "message": {"role": "user", "content": "fix it"}, "sessionId": "cli-1"}"#,
            "\n",
            r#"{"type": "assistant", "message": {"role": "assistant", "model": "claude-sonnet-5", "content": [{"type": "text", "text": "all done"}], "stop_reason": "end_turn"}, "sessionId": "cli-1"}"#,
        );
        let root = chat(dir.path(), "abcd", "cli-1", &meta, transcript);
        let sessions = list_sessions_in(&[root], at, 2 * 60 * 60 * 1000);
        assert_eq!(sessions.len(), 1);
        let session = &sessions[0];
        assert_eq!(session.provider, "claudeDesktop");
        assert_eq!(session.session_id, "cli-1");
        assert_eq!(session.title.as_deref(), Some("Test chat"));
        assert_eq!(session.cwd.as_deref(), Some(r"D:\proj"));
        assert_eq!(session.phase, "completed");
        assert_eq!(session.last_message.as_deref(), Some("all done"));
        assert_eq!(session.host.as_ref().map(|host| host.name.as_str()), Some("Claude"));
    }

    #[test]
    fn a_turn_still_running_stays_running_and_archived_chats_are_left_out() {        let dir = tempdir();
        let at = now();
        let running = format!(
            r#"{{"sessionId": "local_abcd-1111-2222", "cliSessionId": "cli-1", "title": "Running", "lastActivityAt": {at}, "isArchived": false}}"#
        );
        let still_working = r#"{"type": "user", "message": {"role": "user", "content": "do it"}, "sessionId": "cli-1"}"#;
        let root = chat(dir.path(), "abcd", "cli-1", &running, still_working);
        let sessions = list_sessions_in(&[root.clone()], at, 2 * 60 * 60 * 1000);
        assert_eq!(sessions.len(), 1);
        assert_eq!(sessions[0].phase, "running");

        let archived = format!(
            r#"{{"sessionId": "local_abcd-1111-2222", "cliSessionId": "cli-1", "title": "Old", "lastActivityAt": {at}, "isArchived": true}}"#
        );
        fs::write(
            root.join("space").join("profile").join("local_abcd-1111-2222.json"),
            archived,
        ).unwrap();
        assert!(list_sessions_in(&[root], at, 2 * 60 * 60 * 1000).is_empty());
    }

    /// Manual check on this machine: cargo test --manifest-path src-tauri/Cargo.toml \\
    /// show_desktop_sessions -- --ignored --nocapture
    #[test]
    #[ignore]
    fn show_desktop_sessions() {
        let at = now();
        for session in list_sessions(at, 2 * 60 * 60 * 1000) {
            println!(
                "{} | {} | {} | {} | {}",
                session.session_id,
                session.title.unwrap_or_default(),
                session.phase,
                session.model.unwrap_or_default(),
                session.cwd.unwrap_or_default()
            );
        }
    }
}
