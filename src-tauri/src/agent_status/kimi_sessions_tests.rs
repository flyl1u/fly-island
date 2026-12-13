use super::*;

fn line(at: f64, kind: &str, payload: &str) -> String {
    format!(r#"{{"timestamp": {at}, "message": {{"type": "{kind}", "payload": {payload}}}}}"#)
}

#[test]
fn a_turn_runs_until_it_ends() {
    let log = [
        r#"{"type": "metadata", "protocol_version": "1.4"}"#.to_string(),
        line(10.0, "TurnBegin", r#"{"user_input": "fix the tests"}"#),
        line(11.0, "StepBegin", r#"{"n": 1}"#),
        line(11.5, "TextPart", r#"{"type": "text", "text": "Looking"}"#),
        line(12.0, "StepBegin", r#"{"n": 2}"#),
        line(12.5, "TextPart", r#"{"type": "text", "text": "All "}"#),
        line(12.6, "TextPart", r#"{"type": "text", "text": "green."}"#),
        line(12.7, "StatusUpdate", r#"{"context_tokens": 5120}"#),
    ].join("\n");
    let running = read_turn(&log);
    assert!(running.in_turn && !running.waiting);
    assert_eq!(running.prompt.as_deref(), Some("fix the tests"));
    assert_eq!(running.prompt_at, Some(10_000));
    assert_eq!(running.reply.as_deref(), Some("All green."));
    assert_eq!(running.context_tokens, Some(5120));
    let done = read_turn(&format!("{log}\n{}", line(13.0, "TurnEnd", "{}")));
    assert!(!done.in_turn);
    assert_eq!(summary("s".into(), done, 0, None, None, 20_000).phase, "completed");
}

#[test]
fn an_open_approval_waits_on_the_user() {
    let ask = [
        line(1.0, "TurnBegin", r#"{"user_input": [{"type": "text", "text": "deploy"}]}"#),
        line(2.0, "ApprovalRequest", r#"{"id": "a1", "tool_call_id": "t", "sender": "Shell", "action": "run", "description": "x"}"#),
    ].join("\n");
    let turn = read_turn(&ask);
    assert!(turn.waiting);
    assert_eq!(summary("s".into(), turn, 0, None, None, 3_000).phase, "waiting");
    let answered = read_turn(&format!("{ask}\n{}", line(3.0, "ApprovalResponse", r#"{"request_id": "a1", "response": "approve"}"#)));
    assert!(answered.in_turn && !answered.waiting);
}

fn code_line(time: i64, kind: &str, fields: &str) -> String {
    let sep = if fields.is_empty() { "" } else { ", " };
    format!(r#"{{"type": "{kind}"{sep}{fields}, "time": {time}}}"#)
}

fn code_part(time: i64, part: &str) -> String {
    code_line(time, "context.append_loop_event", &format!(r#""agentId": "main", "event": {{"type": "content.part", "part": {part}}}"#))
}

fn code_step(time: i64) -> String {
    code_line(time, "context.append_loop_event", r#""agentId": "main", "event": {"type": "step.begin", "step": 1}"#)
}

#[test]
fn a_kimi_code_turn_runs_until_it_ends() {
    let log = [
        r#"{"type": "metadata", "protocol_version": "1.5", "created_at": 9000}"#.to_string(),
        code_line(10_000, "turn.prompt", r#""agentId": "main", "input": [{"type": "text", "text": "fix the tests"}], "origin": {"kind": "user"}, "turnId": 0"#),
        code_step(11_000),
        code_part(11_100, r#"{"type": "think", "think": "Let me look."}"#),
        code_part(11_500, r#"{"type": "text", "text": "Looking"}"#),
        code_step(12_000),
        code_part(12_500, r#"{"type": "text", "text": "All "}"#),
        code_part(12_600, r#"{"type": "text", "text": "green."}"#),
        code_line(12_700, "token_counting.measured", r#""agentId": "main", "length": 4, "tokens": 5120"#),
    ].join("\n");
    let running = read_turn(&log);
    assert!(running.in_turn && !running.waiting);
    assert_eq!(running.prompt.as_deref(), Some("fix the tests"));
    assert_eq!(running.prompt_at, Some(10_000));
    assert_eq!(running.newest_at, Some(12_700));
    assert_eq!(running.reply.as_deref(), Some("All green."));
    assert_eq!(running.context_tokens, Some(5120));
    let ended = code_line(13_000, "turn.ended", r#""agentId": "main", "turnId": 0, "reason": "completed""#);
    let done = read_turn(&format!("{log}\n{ended}"));
    assert!(!done.in_turn);
    assert_eq!(summary("s".into(), done, 0, None, None, 20_000).phase, "completed");
}

#[test]
fn a_kimi_code_interaction_waits_on_the_user() {
    let ask = [
        code_line(1_000, "turn.prompt", r#""agentId": "main", "input": [{"type": "text", "text": "deploy"}], "origin": {"kind": "user"}"#),
        code_line(2_000, "interaction.request", r#""agentId": "main", "id": "i1", "kind": "approval", "toolCallId": "t", "request": {}"#),
    ].join("\n");
    let turn = read_turn(&ask);
    assert!(turn.waiting);
    assert_eq!(summary("s".into(), turn, 0, None, None, 3_000).phase, "waiting");
    let resolved = code_line(3_000, "interaction.resolved", r#""agentId": "main", "id": "i1""#);
    let answered = read_turn(&format!("{ask}\n{resolved}"));
    assert!(answered.in_turn && !answered.waiting);
}

#[test]
fn an_injected_kimi_code_turn_keeps_the_typed_prompt() {
    let log = [
        code_line(1_000, "turn.prompt", r#""agentId": "main", "input": [{"type": "text", "text": "watch the build"}], "origin": {"kind": "user"}"#),
        code_line(2_000, "turn.ended", r#""agentId": "main", "reason": "completed""#),
        code_line(3_000, "turn.prompt", r#""agentId": "main", "input": [{"type": "text", "text": "<cron>check</cron>"}], "origin": {"kind": "cron_job"}"#),
    ].join("\n");
    let turn = read_turn(&log);
    assert!(turn.in_turn);
    assert_eq!(turn.prompt.as_deref(), Some("watch the build"));
    assert_eq!(turn.prompt_at, Some(3_000));
    assert_eq!(turn.owner_prompt_at, Some(1_000));
}

#[test]
fn a_session_copied_from_kimi_cli_shows_its_last_answer() {
    let log = [
        code_line(1_000, "turn.prompt", r#""agentId": "main", "input": [{"type": "text", "text": "List the files."}], "origin": {"kind": "user"}"#),
        r#"{"type": "context.append_message", "message": {"role": "assistant", "content": [{"type": "think", "think": "Use the shell."}, {"type": "text", "text": "One file: a.txt."}]}}"#.to_string(),
        code_line(1_000, "turn.ended", r#""agentId": "main", "reason": "completed""#),
    ].join("\n");
    let turn = read_turn(&log);
    assert!(!turn.in_turn);
    assert_eq!(turn.reply.as_deref(), Some("One file: a.txt."));
}

#[test]
fn lists_kimi_code_and_kimi_cli_sessions() {
    let home = std::env::temp_dir().join(format!("fly-island-kimi-{}", std::process::id()));
    let _ = fs::remove_dir_all(&home);
    let code = home.join(".kimi-code/sessions/wd_demo_0123456789ab/session_a");
    fs::create_dir_all(code.join("agents/main")).unwrap();
    fs::write(code.join("state.json"), r#"{"id": "session_a", "cwd": "/work/demo", "title": "New Session", "archived": false}"#).unwrap();
    fs::write(code.join("agents/main/wire.jsonl"), [
        r#"{"type": "metadata", "protocol_version": "1.5"}"#.to_string(),
        code_line(1_000, "turn.prompt", r#""agentId": "main", "input": [{"type": "text", "text": "add a health check"}], "origin": {"kind": "user"}"#),
    ].join("\n")).unwrap();
    let archived = home.join(".kimi-code/sessions/wd_demo_0123456789ab/session_b");
    fs::create_dir_all(archived.join("agents/main")).unwrap();
    fs::write(archived.join("state.json"), r#"{"id": "session_b", "archived": true}"#).unwrap();
    fs::write(archived.join("agents/main/wire.jsonl"), code_line(1_000, "turn.prompt", r#""input": "old""#)).unwrap();
    let cli = home.join(".kimi/sessions/0123abcd/cli-session");
    fs::create_dir_all(&cli).unwrap();
    fs::write(cli.join("wire.jsonl"), line(1.0, "TurnBegin", r#"{"user_input": "fix the tests"}"#)).unwrap();

    let now = system_time_to_unix_millis(std::time::SystemTime::now()).unwrap();
    let mut sessions = list_sessions(&home, now, 60_000);
    sessions.sort_by(|a, b| a.session_id.cmp(&b.session_id));
    let found: Vec<_> = sessions.iter().map(|s| (s.session_id.as_str(), s.title.as_deref(), s.cwd.as_deref())).collect();
    assert_eq!(found, [
        ("cli-session", Some("fix the tests"), None),
        ("session_a", Some("add a health check"), Some("/work/demo")),
    ]);
    let _ = fs::remove_dir_all(&home);
}
