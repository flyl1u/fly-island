use super::*;
use std::{
    fs,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

fn test_directory(name: &str) -> PathBuf {
    let suffix = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("system clock must be after the epoch")
        .as_nanos();
    std::env::temp_dir().join(format!("fly-agent-claude-{name}-{}-{suffix}", std::process::id()))
}

#[test]
fn running_hook_passes_script_path_as_unquoted_argument() {
    let path = Path::new(r"C:\Users\a b\fly-island-agent-running.cmd");
    let entry = claude_code_running_hook_entry(path);
    let args = entry["hooks"][0]["args"].as_array().unwrap();

    assert_eq!(
        args,
        &vec![
            json!("/d"),
            json!("/c"),
            json!(r"C:\Users\a b\fly-island-agent-running.cmd"),
            json!("claudeCode"),
        ]
    );
    assert!(args.iter().all(|arg| !arg.as_str().unwrap().contains('"')));
}

#[test]
fn only_waiting_notifications_save_their_input() {
    let running = Path::new(r"C:\fly-island-agent-running.cmd");
    let status = Path::new(r"C:\fly-island-agent-status.ps1");
    let mut hooks = Map::new();
    install_claude_code_hook_events(&mut hooks, claude_code_hook_entries(running, status));

    let last_arg = |event: &str| {
        hooks[event][0]["hooks"][0]["args"]
            .as_array()
            .unwrap()
            .last()
            .cloned()
    };
    // Prompts and tool calls only mark the session as running; nothing is saved.
    assert_eq!(last_arg("UserPromptSubmit"), Some(json!("claudeCode")));
    assert_eq!(last_arg("PreToolUse"), Some(json!("claudeCode")));
    assert_eq!(last_arg("Notification"), Some(json!("notification")));
    assert_eq!(
        hooks["Notification"][0]["matcher"],
        json!("permission_prompt|elicitation_dialog|agent_needs_input")
    );
    assert_eq!(last_arg("Stop"), Some(json!("completed")));
    assert_eq!(last_arg("SubagentStop"), Some(json!("completed")));
    assert_eq!(hooks["SubagentStop"][0]["hooks"][0]["async"], json!(true));
    // Session start and end record the session's process and terminal, the start in the background.
    assert_eq!(last_arg("SessionStart"), Some(json!("start")));
    assert_eq!(hooks["SessionStart"][0]["hooks"][0]["async"], json!(true));
    assert_eq!(last_arg("SessionEnd"), Some(json!("end")));
    assert!(hooks["SessionEnd"][0]["hooks"][0].get("async").is_none());
    assert!(hooks["SessionStart"][0]["hooks"][0]["args"][4]
        .as_str()
        .is_some_and(|path| path.ends_with("fly-island-agent-session.ps1")));
    assert_eq!(last_arg("PermissionRequest"), Some(json!("notification")));
    assert!(hooks["PermissionRequest"][0].get("matcher").is_none());
}

#[test]
fn approval_hook_sits_beside_the_status_hook_and_repair_replaces_it() {
    let running = Path::new(r"C:\fly-island-agent-running.cmd");
    let status = Path::new(r"C:\fly-island-agent-status.ps1");
    let approval = |port: u16| ApprovalHook {
        url: format!("http://127.0.0.1:{port}/claude/permission-request"),
        question_url: Some(format!("http://127.0.0.1:{port}/claude/ask-user-question")),
        activity_url: Some(format!("http://127.0.0.1:{port}/claude/activity")),
        token: "t".to_string(),
    };
    let mine = json!({ "hooks": [{ "type": "command", "command": "my-own-hook" }] });
    let mut hooks = Map::new();
    hooks.insert("PermissionRequest".to_string(), json!([mine]));

    install_claude_code_hook_events(&mut hooks, claude_code_installed_entries(running, status, Some(&approval(47830))));
    // The endpoint moved to another port: Install/Repair writes the new address once.
    install_claude_code_hook_events(&mut hooks, claude_code_installed_entries(running, status, Some(&approval(51000))));

    let entries = hooks["PermissionRequest"].as_array().unwrap();
    assert_eq!(entries.len(), 3, "the user's hook, the status hook and the approval hook");
    assert_eq!(entries[0], mine);
    assert_eq!(entries[1]["hooks"][0]["type"], json!("command"));
    let hook = &entries[2]["hooks"][0];
    assert_eq!(hook["type"], json!("http"));
    assert_eq!(hook["url"], json!("http://127.0.0.1:51000/claude/permission-request"));
    assert_eq!(hook["headers"]["Authorization"], json!("Bearer t"));
    assert_eq!(hook["timeout"], json!(APPROVAL_HOOK_TIMEOUT_SECONDS));
    assert!(value_contains_fly_island_hook_signature(hook));

    // The question hook: after the match-all status hook, only for AskUserQuestion.
    let pre_tool = hooks["PreToolUse"].as_array().unwrap();
    assert_eq!(pre_tool.len(), 2, "the status hook and the question hook");
    assert_eq!(pre_tool[0]["matcher"], json!("*"));
    assert_eq!(pre_tool[1]["matcher"], json!("AskUserQuestion"));
    let question = &pre_tool[1]["hooks"][0];
    assert_eq!(question["url"], json!("http://127.0.0.1:51000/claude/ask-user-question"));
    assert_eq!(question["timeout"], json!(APPROVAL_HOOK_TIMEOUT_SECONDS));
    assert!(value_contains_fly_island_hook_signature(question));

    // The activity hook: in the background, posting stdin to the new address, after each status hook.
    for event in ACTIVITY_EVENTS {
        let activity = &hooks[event].as_array().unwrap().last().unwrap()["hooks"][0];
        assert_eq!((activity["command"].as_str(), activity["async"].as_bool()), (Some("curl.exe"), Some(true)), "{event}");
        assert_eq!(activity["args"].as_array().unwrap().last(), Some(&json!("http://127.0.0.1:51000/claude/activity")));
        assert!(activity["args"].as_array().unwrap().contains(&json!("@-")) && value_contains_fly_island_hook_signature(activity));
    }
    assert_eq!(hooks["Stop"].as_array().unwrap().len(), 2, "the status hook and one activity hook");
    assert_eq!(hooks["PostToolUse"].as_array().unwrap().len(), 1);

    // Without the endpoint only the status hooks are written, and the old approval hooks go.
    install_claude_code_hook_events(&mut hooks, claude_code_installed_entries(running, status, None));
    assert_eq!(hooks["PermissionRequest"].as_array().unwrap().len(), 2);
    assert_eq!(hooks["PreToolUse"].as_array().unwrap().len(), 1);
    assert_eq!(hooks["Stop"].as_array().unwrap().len(), 1);
    assert!(hooks.get("PostToolUse").is_none() && hooks.get("PermissionDenied").is_none(), "emptied events are dropped");
}

#[test]
fn install_refuses_non_utf8_settings_without_changing_bytes() {
    let directory = test_directory("non-utf8");
    fs::create_dir_all(&directory).expect("test directory should be created");
    let config_path = directory.join("settings.json");
    // GBK bytes for "中文" inside a JSON string.
    let original = b"{\"model\": \"opus\", \"note\": \"\xd6\xd0\xce\xc4\"}".to_vec();
    fs::write(&config_path, &original).expect("settings should be written");
    let running = Path::new(r"C:\fly-island-agent-running.cmd");
    let status = Path::new(r"C:\fly-island-agent-status.ps1");

    let error = install_claude_code_status_hooks(&config_path, running, status, None)
        .expect_err("settings that cannot be read as UTF-8 must not be overwritten");

    assert!(error.contains(&config_path.display().to_string()), "error should name the path: {error}");
    assert!(error.to_lowercase().contains("utf"), "error should name the reason: {error}");
    assert_eq!(fs::read(&config_path).expect("settings should still be readable"), original);

    fs::remove_dir_all(directory).expect("test directory should be removed");
}

#[test]
fn install_succeeds_when_settings_are_missing_or_empty() {
    let directory = test_directory("missing-empty");
    fs::create_dir_all(&directory).expect("test directory should be created");
    let running = Path::new(r"C:\fly-island-agent-running.cmd");
    let status = Path::new(r"C:\fly-island-agent-status.ps1");

    let missing = directory.join("missing.json");
    install_claude_code_status_hooks(&missing, running, status, None).expect("missing settings are created");
    let written: Value = serde_json::from_str(&fs::read_to_string(&missing).expect("settings written"))
        .expect("written settings should be JSON");
    assert!(written["hooks"]["Stop"].is_array());

    let empty = directory.join("empty.json");
    fs::write(&empty, "").expect("empty settings should be written");
    install_claude_code_status_hooks(&empty, running, status, None).expect("empty settings are filled");
    let written: Value = serde_json::from_str(&fs::read_to_string(&empty).expect("settings written"))
        .expect("filled settings should be JSON");
    assert!(written["hooks"]["Stop"].is_array());

    fs::remove_dir_all(directory).expect("test directory should be removed");
}

#[test]
fn install_preserves_existing_user_settings() {
    let directory = test_directory("preserve");
    fs::create_dir_all(&directory).expect("test directory should be created");
    let config_path = directory.join("settings.json");
    let original = r#"{"model":"opus","permissions":{"allow":["Bash(ls:*)"]}}"#;
    fs::write(&config_path, original).expect("settings should be written");
    let running = Path::new(r"C:\fly-island-agent-running.cmd");
    let status = Path::new(r"C:\fly-island-agent-status.ps1");

    install_claude_code_status_hooks(&config_path, running, status, None).expect("existing settings are updated");

    let written: Value = serde_json::from_str(&fs::read_to_string(&config_path).expect("settings written"))
        .expect("written settings should be JSON");
    assert_eq!(written["model"], json!("opus"));
    assert_eq!(written["permissions"]["allow"], json!(["Bash(ls:*)"]));
    assert!(written["hooks"]["Stop"].is_array());
    assert!(written["hooks"]["PreToolUse"].is_array());

    fs::remove_dir_all(directory).expect("test directory should be removed");
}

#[test]
fn install_refuses_non_object_hooks_without_changing_settings() {
    let directory = test_directory("hooks-not-object");
    fs::create_dir_all(&directory).expect("test directory should be created");
    let config_path = directory.join("settings.json");
    let original = r#"{"model":"opus","hooks":"keep-me"}"#.to_string();
    fs::write(&config_path, &original).expect("settings should be written");
    let running = Path::new(r"C:\fly-island-agent-running.cmd");
    let status = Path::new(r"C:\fly-island-agent-status.ps1");

    let error = install_claude_code_status_hooks(&config_path, running, status, None)
        .expect_err("a non-object hooks field must not be replaced");

    assert!(error.contains(&config_path.display().to_string()), "error should name the path: {error}");
    assert!(error.contains("hooks"), "error should name the field: {error}");
    assert_eq!(fs::read_to_string(&config_path).expect("settings should still be readable"), original);

    fs::remove_dir_all(directory).expect("test directory should be removed");
}

#[test]
fn an_unknown_event_shape_is_not_replaced_during_repair() {
    let dir = test_directory("bad-event");
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("settings.json");
    let original = r#"{"hooks":{"Stop":{"keep":"my hook"}}}"#;
    fs::write(&path, original).unwrap();
    let result = install_claude_code_status_hooks(&path, Path::new("r.cmd"), Path::new("s.ps1"), None);
    assert!(result.unwrap_err().contains("hooks.Stop"));
    assert_eq!(fs::read_to_string(&path).unwrap(), original);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn repair_collapses_case_variants_but_keeps_user_commands_and_independent_hooks() {
    use super::super::hooks_state::{claude_code_hooks_state, HookInstallState};
    use super::super::uninstall::remove_claude_code_hooks;
    let dir = test_directory("approval-case");
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("settings.json");
    let running = dir.join(AGENT_RUNNING_SCRIPT_FILE_NAME);
    let status = dir.join(AGENT_STATUS_SCRIPT_FILE_NAME);
    let approval = ApprovalHook {
        url: "http://127.0.0.1:49021/claude/permission-request".into(),
        question_url: Some("http://127.0.0.1:49021/claude/ask-user-question".into()),
        activity_url: Some("http://127.0.0.1:49021/claude/activity".into()),
        token: "token".into(),
    };
    let install = |endpoint| install_claude_code_status_hooks(&path, &running, &status, endpoint).unwrap();
    let read = || fs::read_to_string(&path).unwrap();
    let state = || claude_code_hooks_state(Some(&read()), &running, &status, Some(&approval));
    let mine = json!([
        {"type":"command", "command":"echo fly-island-agent-status.ps1"},
        {"type":"command", "command":"fly-island-agent-personal.cmd"},
        {"type":"command", "command":"node", "args":["audit.js", "fly-island-agent-running.cmd"]},
        {"type":"command", "command":"my-hook", "notes":["fly-island-agent-session.ps1"]},
        {"type":"http", "url":"https://example.org/hook", "headers":{"X-Note":"fly-island-agent-approval"}}
    ]);
    let original = json!({"model":"keep", "hooks":{"PermissionRequest":[{"hooks":mine}]}});
    fs::write(&path, original.to_string()).unwrap();
    assert_eq!(state(), HookInstallState::NotInstalled);
    install(Some(&approval));
    let canonical = read();
    assert_eq!(state(), HookInstallState::Current);
    let mut mixed = parse_settings(&canonical).unwrap();
    for (event, index) in [("PermissionRequest", 2), ("PreToolUse", 1)] {
        let mut duplicate = mixed["hooks"][event][index]["hooks"][0].clone();
        let headers = duplicate["headers"].as_object_mut().unwrap();
        let marker = headers.remove(APPROVAL_HOOK_MARKER_HEADER).unwrap();
        headers.insert("x-FLY-island-hook".into(), json!(marker.as_str().unwrap().to_ascii_uppercase()));
        mixed["hooks"][event][0]["hooks"].as_array_mut().unwrap().push(duplicate);
    }
    fs::write(&path, mixed.to_string()).unwrap();
    assert_eq!(state(), HookInstallState::Outdated);
    for _ in 0..2 {
        install(Some(&approval));
        assert_eq!(read(), canonical);
        let repaired = parse_settings(&read()).unwrap();
        let groups = repaired["hooks"]["PermissionRequest"].as_array().unwrap();
        assert_eq!(groups.len(), 3);
        assert_eq!(groups[0]["hooks"], mine);
        assert_eq!(groups[2]["hooks"][0]["url"], approval.url);
    }
    install(None);
    assert!(!read().contains("127.0.0.1"));
    for _ in 0..2 {
        remove_claude_code_hooks(&path).unwrap();
        assert_eq!(parse_settings(&read()).unwrap(), original);
    }
    install(Some(&approval));
    assert_eq!(read(), canonical);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn duplicate_json_keys_and_edited_approval_headers_are_never_overwritten() {
    let dir = test_directory("ambiguous");
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("settings.json");
    let url = "http://127.0.0.1:40211/claude/permission-request";
    let endpoint = ApprovalHook { url: url.into(), token: "new".into(), question_url: None, activity_url: None };
    let mut edited = claude_code_http_hook_entry(url, "private", "approval");
    edited["hooks"][0]["headers"]["X-Custom"] = json!("private");
    let mut duplicate = edited.clone();
    duplicate["hooks"][0]["headers"].as_object_mut().unwrap().remove("X-Custom");
    duplicate["hooks"][0]["headers"]["x-fly-island-hook"] = json!("fly-island-agent-question");
    for original in [
        r#"{"hooks":{"Stop":[{"hooks":[{"command":"fly-island-agent-status.ps1"}]}]},"h\u006foks":{}}"#.to_string(),
        r#"{"preferences":{"name":"private","name":42},"hooks":{"Stop":[{"hooks":[{"command":"fly-island-agent-status.ps1"}]}]}}"#.to_string(),
        json!({"hooks":{"PermissionRequest":[edited]}}).to_string(),
        json!({"hooks":{"PermissionRequest":[duplicate]}}).to_string(),
        json!({"hooks":{"PermissionRequest":[{"hooks":[{"type":"http","url":url}]}]}}).to_string(),
    ] {
        fs::write(&path, &original).unwrap();
        let error = install_claude_code_status_hooks(&path, Path::new("r.cmd"), Path::new("s.ps1"), Some(&endpoint)).unwrap_err();
        assert!(error.contains("settings.json") && !error.contains("private"));
        assert_eq!(fs::read_to_string(&path).unwrap(), original);
        super::super::uninstall::remove_claude_code_hooks(&path).unwrap_err();
        assert_eq!(fs::read_to_string(&path).unwrap(), original);
    }
    fs::remove_dir_all(dir).unwrap();
}
