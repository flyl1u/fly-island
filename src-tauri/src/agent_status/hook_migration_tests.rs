use super::*;
use super::super::transfer::AgentTransfer;
use std::{cell::Cell, fs, time::{SystemTime, UNIX_EPOCH}};

struct Home(PathBuf);

impl Home {
    fn new() -> Self {
        let suffix = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let root = std::env::temp_dir().join(format!("hook-recovery-{}-{suffix}", std::process::id()));
        fs::create_dir_all(root.join(".codex")).unwrap();
        fs::create_dir_all(root.join(".claude")).unwrap();
        Self(root)
    }

    fn codex(&self) -> PathBuf { self.0.join(".codex/config.toml") }
    fn claude(&self) -> PathBuf { self.0.join(".claude/settings.json") }

    fn scripts(&self) -> Result<Scripts, String> {
        Ok(Scripts { root: self.0.join("scripts"), asynchronous: false, approval: None })
    }
}

impl Drop for Home {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn transfer(codex: bool, claude: bool) -> AgentTransfer {
    serde_json::from_value(serde_json::json!({
        "codex": codex, "claudeCode": claude, "replyMarker": true,
    })).unwrap()
}

const INVALID: &str = "bad = 'private\n[[hooks.Stop]]\n[[hooks.Stop.hooks]]\ncommand='fly-island-agent-status.ps1'\n";

#[test]
fn failing_codex_does_not_block_claude_on_install_or_subsequent_repair() {
    let home = Home::new();
    fs::write(home.codex(), INVALID).unwrap();
    let run = || apply(&home.0, Change::Install, Change::Install, || home.scripts());
    let errors = run();
    assert_eq!(errors.len(), 1);
    assert!(errors[0].contains("config.toml") && !errors[0].contains("private"));
    assert_eq!(fs::read_to_string(home.codex()).unwrap(), INVALID);
    let first = fs::read_to_string(home.claude()).unwrap();
    assert!(first.contains("fly-island-agent-running.cmd"));
    fs::write(home.codex(), "model='kept'").unwrap();
    assert!(run().is_empty());
    let repaired = fs::read_to_string(home.codex()).unwrap();
    assert!(repaired.contains("model='kept'") && repaired.contains("fly-island-agent-"));
    assert!(run().is_empty());
    assert_eq!(fs::read_to_string(home.codex()).unwrap(), repaired);
    assert_eq!(fs::read_to_string(home.claude()).unwrap(), first);
}

#[test]
fn import_reports_unremoved_or_uninstallable_hooks_and_still_restores_other_settings() {
    let home = Home::new();
    fs::write(home.codex(), INVALID).unwrap();
    for enabled in [true, false] {
        let marker = Cell::new(false);
        let errors = transfer(enabled, enabled).restore_at(
            Ok(home.0.clone()), |_| home.scripts(), |value| { marker.set(value); Ok(()) },
        );
        assert_eq!(errors.len(), 1);
        assert!(errors[0].contains("config.toml") && !errors[0].contains("private"));
        assert_eq!(fs::read_to_string(home.codex()).unwrap(), INVALID);
        assert_eq!(fs::read_to_string(home.claude()).unwrap().contains("fly-island-agent-"), enabled);
        assert!(marker.get());
    }
}

#[test]
fn script_failure_only_skips_installations_and_aggregates_independent_errors() {
    let home = Home::new();
    assert!(apply(&home.0, Change::Keep, Change::Install, || home.scripts()).is_empty());
    let errors = transfer(true, false).restore_at(
        Ok(home.0.clone()), |_| Err("scripts unavailable".into()), |_| Err("marker unavailable".into()),
    );
    assert_eq!(errors.len(), 2);
    assert!(errors[0].contains("scripts unavailable") && errors[1].contains("marker unavailable"));
    assert!(!home.codex().exists());
    assert!(!fs::read_to_string(home.claude()).unwrap().contains("fly-island-agent-"));
    let errors = transfer(false, false).restore_at(
        Err("no home".into()), |_| panic!("no installation requested"), |_| Err("marker".into()),
    );
    assert_eq!(errors, ["no home", "marker"]);
}

#[test]
fn legacy_repair_updates_claude_even_when_codex_is_ambiguous() {
    let home = Home::new();
    let (_, signature) = legacy_migration::legacy_hook_parts();
    let codex = format!("[[hooks.Stop]]\nmatcher='custom'\n[[hooks.Stop.hooks]]\ncommand='{signature}status.ps1'");
    fs::write(home.codex(), &codex).unwrap();
    fs::write(home.claude(), format!(r#"{{"hooks":{{"Stop":[{{"hooks":[{{"command":"{signature}status.ps1"}}]}}]}}}}"#)).unwrap();
    let error = repair_at(&home.0, |_| home.scripts()).unwrap_err();
    assert!(error.contains("config.toml"));
    assert_eq!(fs::read_to_string(home.codex()).unwrap(), codex);
    let claude = fs::read_to_string(home.claude()).unwrap();
    assert!(claude.contains("fly-island-agent-") && !claude.contains(signature));
    fs::write(home.codex(), codex.replace("matcher='custom'\n", "")).unwrap();
    repair_at(&home.0, |_| home.scripts()).unwrap();
    repair_at(&home.0, |_| panic!("no legacy scripts remain")).unwrap();
    assert_eq!(fs::read_to_string(home.claude()).unwrap(), claude);
}

#[test]
fn both_invalid_configs_are_reported_without_exposing_contents() {
    let home = Home::new();
    fs::write(home.codex(), INVALID).unwrap();
    fs::write(home.claude(), r#"{"secret":"private","hooks":{"Stop":false}}"#).unwrap();
    let errors = apply(&home.0, Change::Install, Change::Install, || home.scripts());
    assert_eq!(errors.len(), 2);
    let error = finish(errors).unwrap_err();
    assert!(error.contains("config.toml") && error.contains("settings.json"));
    assert!(!error.contains("private"));
}

#[test]
fn startup_does_not_install_hooks_for_user_references_to_old_script_names() {
    let home = Home::new();
    let (_, old) = legacy_migration::legacy_hook_parts();
    let codex = format!("# {old}running.cmd\n[[hooks.Stop]]\n[[hooks.Stop.hooks]]\ncommand='echo {old}status.ps1'\n");
    let claude = serde_json::json!({"hooks":{"Stop":[{"hooks":[
        {"command":"node","args":["check.js",format!("{old}status.ps1")]},
        {"command":"mine","description":format!("{old}running.cmd")}
    ]}]}}).to_string();
    fs::write(home.codex(), &codex).unwrap();
    fs::write(home.claude(), &claude).unwrap();
    repair_at(&home.0, |_| panic!("references do not opt the user in")).unwrap();
    assert_eq!(fs::read_to_string(home.codex()).unwrap(), codex);
    assert_eq!(fs::read_to_string(home.claude()).unwrap(), claude);
}

#[test]
fn staging_does_not_truncate_neighbouring_files_or_delete_the_original_on_error() {
    let home = Home::new();
    for path in [home.codex(), home.claude()] {
        fs::write(&path, "original").unwrap();
        let neighbour = path.with_extension("tmp");
        fs::write(&neighbour, "private").unwrap();
        let mut stage = path.as_os_str().to_owned();
        stage.push(format!(".fly-island-{}.tmp", std::process::id()));
        fs::write(&stage, "busy").unwrap();
        super::super::write_text_file(&path, "new").unwrap_err();
        assert_eq!(fs::read_to_string(&stage).unwrap(), "busy");
        assert_eq!(fs::read_to_string(&path).unwrap(), "original");
        fs::remove_file(&stage).unwrap();
        super::super::write_text_file(&path, "new").unwrap();
        assert_eq!(fs::read_to_string(&neighbour).unwrap(), "private");
        assert_eq!(fs::read_to_string(&path).unwrap(), "new");
    }
}
