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
