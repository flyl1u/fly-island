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
    std::env::temp_dir().join(format!("fly-agent-codex-{name}-{}-{suffix}", std::process::id()))
}

fn script_paths() -> (PathBuf, PathBuf) {
    (
        PathBuf::from(r"C:\Fly Island\fly-island-agent-running.cmd"),
        PathBuf::from(r"C:\Fly Island\fly-island-agent-status.ps1"),
    )
}

#[test]
fn prompt_submit_hook_only_marks_running() {
    let block = build_codex_hook_block(
        Path::new(r"C:\a b\fly-island-agent-running.cmd"),
        Path::new(r"C:\a b\fly-island-agent-status.ps1"),
        false,
    );
    assert!(!block.contains("async"));
    let background = build_codex_hook_block(Path::new(r"C:\r.cmd"), Path::new(r"C:\s.ps1"), true);
    assert!(background.contains("timeout = 15\nasync = true\n"));
    assert_eq!(background.matches("async = true").count(), 1, "only SessionStart runs in the background");

    assert!(block.contains(
        r#"command = "cmd.exe /d /s /c \"\"C:\\a b\\fly-island-agent-running.cmd\" codex\"""#
    ));
    assert!(!block.contains("capture"));
    assert!(block.contains(
        r#"command = "cmd.exe /d /s /c \"\"C:\\a b\\fly-island-agent-running.cmd\" codex notification\"""#
    ));
    assert!(block.contains("[[hooks.SessionStart]]") && block.contains("[[hooks.PermissionRequest]]"));
    assert!(block.contains(r#"fly-island-agent-session.ps1\" codex start"#));
    assert_eq!(
        agent_running_command(Path::new(r"C:\s.cmd"), "codex"),
        r#"cmd.exe /d /s /c ""C:\s.cmd" codex""#
    );
}

#[test]
fn install_refuses_non_utf8_config_without_changing_bytes() {
    let directory = test_directory("non-utf8");
    fs::create_dir_all(&directory).expect("test directory should be created");
    let config_path = directory.join("config.toml");
    // GBK bytes for "中文" in a comment, followed by a setting.
    let original = b"model = \"gpt-5\"\n# \xd6\xd0\xce\xc4\n".to_vec();
    fs::write(&config_path, &original).expect("config should be written");
    let (running, status) = script_paths();

    let error = install_codex_status_hooks(&config_path, &running, &status, false)
        .expect_err("a config that cannot be read as UTF-8 must not be overwritten");

    assert!(error.contains(&config_path.display().to_string()), "error should name the path: {error}");
    assert!(error.to_lowercase().contains("utf"), "error should name the reason: {error}");
    assert_eq!(fs::read(&config_path).expect("config should still be readable"), original);

    fs::remove_dir_all(directory).expect("test directory should be removed");
}

#[test]
fn install_writes_hook_block_when_config_is_missing() {
    let directory = test_directory("missing");
    fs::create_dir_all(&directory).expect("test directory should be created");
    let config_path = directory.join("config.toml");
    let (running, status) = script_paths();

    install_codex_status_hooks(&config_path, &running, &status, false)
        .expect("a missing config is created");

    let written = fs::read_to_string(&config_path).expect("config should be readable");
    assert!(written.contains(FLY_ISLAND_AGENT_HOOK_BLOCK_BEGIN));
    assert!(written.contains(FLY_ISLAND_AGENT_HOOK_BLOCK_END));
    assert!(written.contains("fly-island-agent-running.cmd"));
    assert!(written.contains("[[hooks.UserPromptSubmit]]"));

    fs::remove_dir_all(directory).expect("test directory should be removed");
}

#[test]
fn install_preserves_existing_user_config() {
    let directory = test_directory("preserve");
    fs::create_dir_all(&directory).expect("test directory should be created");
    let config_path = directory.join("config.toml");
    let original = "model = \"gpt-5\"\n\n[mcp_servers.x]\ncommand = \"node\"\n";
    fs::write(&config_path, original).expect("config should be written");
    let (running, status) = script_paths();

    install_codex_status_hooks(&config_path, &running, &status, false)
        .expect("an existing config is updated");

    let written = fs::read_to_string(&config_path).expect("config should be readable");
    assert!(written.contains("model = \"gpt-5\""));
    assert!(written.contains("[mcp_servers.x]"));
    assert!(written.contains("command = \"node\""));
    assert!(written.contains(FLY_ISLAND_AGENT_HOOK_BLOCK_BEGIN));
    assert!(written.contains(FLY_ISLAND_AGENT_HOOK_BLOCK_END));

    fs::remove_dir_all(directory).expect("test directory should be removed");
}

#[test]
fn removal_keeps_tables_and_user_hooks_inside_the_managed_block() {
    let (running, status) = script_paths();
    let installed = build_codex_hook_block(&running, &status, false);
    let insert_at = installed.find("\n[[hooks.SessionStart]]").expect("SessionStart section should exist");
    let mut content = format!(
        "model = \"gpt-5\"\n\n{}{}\n{}",
        &installed[..insert_at],
        "\n[[hooks.Stop.hooks]]\ntype = \"command\"\ncommand = \"my-own-hook\"\n",
        &installed[insert_at + 1..]
    );
    content = content.replace(
        FLY_ISLAND_AGENT_HOOK_BLOCK_END,
        "[tui]\ntheme = \"dark\"\n\n# END Fly Island Agent Status Hooks",
    );
    assert!(content.contains("my-own-hook") && content.contains("[tui]"));

    let removed = remove_managed_codex_hook_block(&content).expect("valid mixed hooks");

    assert!(!removed.contains(FLY_ISLAND_AGENT_HOOK_BLOCK_BEGIN));
    assert!(!removed.contains(FLY_ISLAND_AGENT_HOOK_BLOCK_END));
    assert!(!removed.contains("fly-island-agent-"));
    assert!(removed.contains("model = \"gpt-5\""));
    assert!(removed.contains("[tui]") && removed.contains("theme = \"dark\""));
    assert!(removed.contains("[[hooks.Stop]]") && removed.contains("my-own-hook"));
    assert!(!removed.contains("[[hooks.UserPromptSubmit]]"));
    assert!(!removed.contains("[[hooks.PermissionRequest]]"));
}

#[test]
fn removal_without_end_marker_keeps_config_after_the_begin_marker() {
    let (running, status) = script_paths();
    let installed = build_codex_hook_block(&running, &status, false);
    let without_end = installed
        .strip_suffix(FLY_ISLAND_AGENT_HOOK_BLOCK_END)
        .expect("block should end with the END marker");
    let content = format!(
        "model = \"gpt-5\"\n\n{}\n[mcp_servers.x]\ncommand = \"node\"\n",
        without_end.trim_end()
    );

    let removed = remove_managed_codex_hook_block(&content).expect("valid partial block");

    assert!(!removed.contains(FLY_ISLAND_AGENT_HOOK_BLOCK_BEGIN));
    assert!(!removed.contains("fly-island-agent-"));
    assert!(removed.contains("model = \"gpt-5\""));
    assert!(removed.contains("[mcp_servers.x]"));
    assert!(removed.contains("command = \"node\""));
}

#[test]
fn reinstalling_keeps_tables_inserted_inside_the_block_and_writes_one_copy() {
    let directory = test_directory("reinstall");
    fs::create_dir_all(&directory).expect("test directory should be created");
    let config_path = directory.join("config.toml");
    let (running, status) = script_paths();
    install_codex_status_hooks(&config_path, &running, &status, false).expect("first install succeeds");
    let installed = fs::read_to_string(&config_path).expect("config should be readable");
    let with_tui = installed.replace(
        FLY_ISLAND_AGENT_HOOK_BLOCK_END,
        "[tui]\ntheme = \"dark\"\n\n# END Fly Island Agent Status Hooks",
    );
    assert!(with_tui.contains("[tui]"));
    fs::write(&config_path, with_tui).expect("edited config should be written");

    install_codex_status_hooks(&config_path, &running, &status, false).expect("repair succeeds");

    let repaired = fs::read_to_string(&config_path).expect("repaired config should be readable");
    assert!(repaired.contains("[tui]") && repaired.contains("theme = \"dark\""));
    assert_eq!(repaired.matches(FLY_ISLAND_AGENT_HOOK_BLOCK_BEGIN).count(), 1);
    assert_eq!(repaired.matches(FLY_ISLAND_AGENT_HOOK_BLOCK_END).count(), 1);
    assert_eq!(repaired.matches("[[hooks.UserPromptSubmit]]").count(), 1);
    assert_eq!(repaired.matches("[[hooks.Stop.hooks]]").count(), 1);
    assert_eq!(repaired.matches("[[hooks.SessionStart]]").count(), 1);
    assert_eq!(repaired.matches("[[hooks.PermissionRequest]]").count(), 1);

    fs::remove_dir_all(directory).expect("test directory should be removed");
}

#[test]
fn removal_still_cleans_legacy_markers_and_hooks() {
    let (marker, signature) = legacy_migration::legacy_hook_parts();
    let legacy = format!(r#"model = "gpt-5"

# BEGIN {marker}

[[hooks.Stop]]
[[hooks.Stop.hooks]]
type = "command"
command = "cmd.exe /d /s /c \"\"C:\\Old\\{signature}running.cmd\" codex\""

# END {marker}

[mcp_servers.x]
command = "node"
"#);
    let removed = remove_managed_codex_hook_block(&legacy).expect("valid legacy hooks");
    assert!(!removed.contains(signature));
    assert!(!removed.contains(marker));
    assert!(!removed.contains("[[hooks.Stop]]"));
    assert!(removed.contains("model = \"gpt-5\""));
    assert!(removed.contains("[mcp_servers.x]"));
    assert!(removed.contains("command = \"node\""));
}

#[test]
fn repair_handles_header_comments_without_removing_unrelated_hooks() {
    let (running, status) = script_paths();
    let original = concat!(
        "[[hooks.Stop]]\r\n[[hooks.Stop.hooks]]\r\n# replaces fly-island-agent-running.cmd\r\n",
        "command = \"mine\" # was fly-island-agent-running.cmd\r\n",
    );
    assert_eq!(remove_managed_codex_hook_block(original).as_deref(), Some(original));
    let block = build_codex_hook_block(&running, &status, true)
        .replace("[[hooks.Stop]]", "[[hooks.Stop]] # comment")
        .replace("[[hooks.Stop.hooks]]", "[[hooks.Stop.hooks]] # command")
        .replace("Fly Island\\\\", "Fly #Island\\\\");
    let removed = remove_managed_codex_hook_block(&format!("{original}{block}")).expect("valid hooks");
    assert!(removed.starts_with(original));
    assert!(removed.contains("# comment") && removed.contains("# command"));
    assert!(!removed[original.len()..].contains("fly-island-agent-"));
}

#[test]
fn repair_and_uninstall_keep_comments_and_tables_between_permission_hooks() {
    let directory = test_directory("interleaved");
    let path = directory.join("config.toml");
    let (running, status) = script_paths();
    let install = || install_codex_status_hooks(&path, &running, &status, true).unwrap();
    let read = || fs::read_to_string(&path).unwrap();
    install();
    let mut edited = read();
    let last = edited.rfind("[[hooks.PermissionRequest.hooks]]").unwrap();
    edited.insert_str(last, "# first child\n[tui]\ntheme = 'dark'\n");
    edited = edited.replace(FLY_ISLAND_AGENT_HOOK_BLOCK_END, &format!(
        "# second child\n{FLY_ISLAND_AGENT_HOOK_BLOCK_END}\n# my MCP settings\n# command = 'disabled'\n[mcp_servers.x]\ncommand = 'node'\n# last line"
    ));
    fs::write(&path, edited.replace('\n', "\r\n")).unwrap();
    let check = |text: &str| {
        let doc = Document::parse(text).unwrap();
        assert_eq!(doc["tui"]["theme"].as_str(), Some("dark"));
        assert_eq!(doc["mcp_servers"]["x"]["command"].as_str(), Some("node"));
        for note in ["# first child", "# second child", "# my MCP settings", "# command = 'disabled'", "# last line"] {
            assert_eq!(text.matches(note).count(), 1, "{note}");
        }
    };
    install();
    let repaired = read();
    check(&repaired);
    assert_eq!(repaired.matches("[[hooks.PermissionRequest.hooks]]").count(), 2);
    install();
    assert_eq!(read(), repaired);
    super::super::uninstall::remove_codex_hooks(&path).unwrap();
    let removed = read();
    check(&removed);
    assert!(!removed.contains("fly-island-agent-"));
    super::super::uninstall::remove_codex_hooks(&path).unwrap();
    assert_eq!(read(), removed);
    fs::remove_dir_all(directory).unwrap();
}

#[test]
fn marker_text_in_strings_and_non_adjacent_user_children_survive_removal() {
    let example = format!(
        "example = '''\n{FLY_ISLAND_AGENT_HOOK_BLOCK_BEGIN}\n[[hooks.Stop]]\n[[hooks.Stop.hooks]]\ncommand = 'fly-island-agent-running.cmd'\n{FLY_ISLAND_AGENT_HOOK_BLOCK_END}\n'''\n"
    );
    let hooks = "[[hooks.Stop]]\n[[hooks.Stop.hooks]]\ncommand='fly-island-agent-running.cmd'\n[tui]\nname='a'\n[[hooks.Stop.hooks]]\ncommand='mine'\n";
    let next = remove_managed_codex_hook_block(&format!("{example}{hooks}")).unwrap();
    assert!(next.starts_with(&example));
    let doc = Document::parse(&next).unwrap();
    assert_eq!(doc["hooks"]["Stop"][0]["hooks"][0]["command"].as_str(), Some("mine"));
    assert_eq!(next.matches("fly-island-agent-running.cmd").count(), 1);
}

#[test]
fn invalid_or_ambiguous_toml_is_never_overwritten_or_echoed() {
    let directory = test_directory("invalid");
    fs::create_dir_all(&directory).unwrap();
    let path = directory.join("config.toml");
    let (running, status) = script_paths();
    for original in [
        "secret = 'do-not-print\n",
        "[tui]\n[tui]\n",
        "hooks = 'do-not-print'\n",
        "[[hooks.Stop]]\n[[hooks.Stop.hooks]]\ncommand='do-not-print'\ncommand_windows='fly-island-agent-running.cmd'\n",
        "[[hooks.Stop]]\n[[hooks.Stop.hooks]]\ncommand='fly-island-agent-running.cmd'\nuser_notes='do-not-print'\n",
    ] {
        fs::write(&path, original).unwrap();
        let error = install_codex_status_hooks(&path, &running, &status, true).unwrap_err();
        assert!(!error.contains("do-not-print"));
        assert_eq!(fs::read_to_string(&path).unwrap(), original);
        let result = super::super::uninstall::remove_codex_hooks(&path);
        if original.contains("fly-island-agent-") {
            let error = result.expect_err("an unremoved managed hook must be reported");
            assert!(error.contains("config.toml") && !error.contains("do-not-print"));
        } else {
            result.unwrap();
        }
        assert_eq!(fs::read_to_string(&path).unwrap(), original);
    }
    fs::remove_dir_all(directory).unwrap();
}

#[test]
fn a_file_ending_in_only_user_comments_keeps_them_after_uninstall() {
    let (running, status) = script_paths();
    let block = build_codex_hook_block(&running, &status, false);
    let tail = "# my notes\n# last comment";
    let removed = remove_managed_codex_hook_block(&format!("{block}\n{tail}")).unwrap();
    assert_eq!(removed.trim(), tail);
}

#[test]
fn custom_commands_inside_a_managed_group_survive_reinstall_and_uninstall() {
    use super::super::uninstall::remove_codex_hooks;
    let dir = test_directory("custom-commands");
    let path = dir.join("config.toml");
    let (running, status) = script_paths();
    let install = || install_codex_status_hooks(&path, &running, &status, true).unwrap();
    let read = || fs::read_to_string(&path).unwrap();
    install();
    let custom = concat!(
        "[[hooks.PermissionRequest.hooks]]\n",
        "type = 'command'\n",
        "command = 'echo fly-island-agent-approval.ps1'\n",
        "command_windows = 'node audit.js fly-island-agent-running.cmd'\n",
        "[[hooks.PermissionRequest.hooks]]\n",
        "command = 'fly-island-agent-personal.cmd'\n",
        "[tui]\ntheme = 'keep'\n",
    );
    let edited = read().replace(FLY_ISLAND_AGENT_HOOK_BLOCK_END, custom);
    fs::write(&path, edited).unwrap();
    install();
    let repaired = read();
    assert!(repaired.contains(custom));
    assert_eq!(repaired.matches(" codex permission").count(), 2, "command and command_windows");
    assert_eq!(repaired.matches(FLY_ISLAND_AGENT_HOOK_BLOCK_BEGIN).count(), 1);
    install();
    assert_eq!(read(), repaired);
    remove_codex_hooks(&path).unwrap();
    let cleaned = read();
    assert!(cleaned.contains(custom.trim_end()));
    assert!(!cleaned.contains(" codex permission"));
    assert!(!may_have_codex_hooks(&cleaned));
    remove_codex_hooks(&path).unwrap();
    assert_eq!(read(), cleaned);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn modified_approval_invocations_cannot_be_deleted_or_duplicated() {
    let dir = test_directory("edited-invocation");
    let path = dir.join("config.toml");
    fs::create_dir_all(&dir).unwrap();
    let (running, status) = script_paths();
    let block = build_codex_hook_block(&running, &status, true);
    for text in [
        block.replace(" codex permission", " codex permission && echo private"),
        block.replace("Updating Fly Island agent status", "private"),
    ] {
        fs::write(&path, &text).unwrap();
        let error = install_codex_status_hooks(&path, &running, &status, true).unwrap_err();
        assert!(error.contains("config.toml") && !error.contains("private"));
        super::super::uninstall::remove_codex_hooks(&path).unwrap_err();
        assert_eq!(fs::read_to_string(&path).unwrap(), text);
    }
    fs::remove_dir_all(dir).unwrap();
}
