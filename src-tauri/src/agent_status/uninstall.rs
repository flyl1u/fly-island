//! `--remove-agent-hooks`: run by the uninstaller when "Delete the application data" is ticked
//! (src-tauri/nsis/installer-hooks.nsh), so Codex and Claude Code are not left calling hook
//! scripts that went with the app data (#80).
//!
//! Only what the island wrote comes out: its marked block in the Codex `config.toml`, its
//! entries (found by their signature) in Claude Code's `settings.json`, and the reply marker
//! rules file. Everything else in those files stays as it is; a file that cannot be read or
//! parsed is left alone.

use std::{fs, path::Path};

use serde_json::Value;

use super::{
    claude_hooks::{remove_managed_claude_code_hooks, value_contains_fly_island_hook_signature},
    codex_hooks::remove_managed_codex_hook_block,
    reply_marker, write_text_file,
};

const ARG: &str = "--remove-agent-hooks";

/// Handles the uninstaller's call and exits; returns at once for any other launch. Called
/// before the app starts, so the single-instance check never sees it.
pub(crate) fn handle_startup() {
    let args = std::env::args().skip(1).collect::<Vec<_>>();
    if let Some(code) = cleanup_exit_code(&args, remove_all, crate::win32::message_box::show_warning) {
        std::process::exit(code);
    }
}

fn cleanup_exit_code(
    args: &[String],
    cleanup: impl FnOnce() -> Result<(), String>,
    warn: impl FnOnce(&str, &str),
) -> Option<i32> {
    if !args.iter().any(|arg| arg == ARG) {
        return None;
    }
    let has_flag = |flag: &str| args.iter().any(|arg| arg.eq_ignore_ascii_case(flag));
    if has_flag("/UPDATE") || has_flag("--update") {
        return Some(0);
    }
    let Err(error) = cleanup() else { return Some(0) };
    eprintln!("{error}");
    // NSIS invokes this only for interactive data deletion, and does not read our exit code.
    if !["/S", "/P", "--silent", "--quiet"].iter().any(|flag| has_flag(flag)) {
        warn("Fly Island", &format!(
            "部分配置未能清理。卸载会删除脚本。请备份下列文件，只移除 Fly Island 的挂钩或回复标记，保留其他设置。\n\n\
             Uninstalling removes the scripts. Back up the files below and remove only Fly Island hooks or reply markers.\n\n\
             Se eliminarán los scripts. Haz una copia de los archivos y quita solo los hooks o marcadores de respuesta de Fly Island.\n\n\
             スクリプトは削除されます。次のファイルをバックアップし、Fly Island のフックや返信マーカーだけを削除してください。\n\n\
             스크립트가 삭제됩니다. 아래 파일을 백업한 후 Fly Island의 훅이나 응답 표시만 제거하세요.\n\n{error}"
        ));
    }
    Some(1)
}

fn remove_all() -> Result<(), String> {
    let home = crate::system::windows_home_dir()?;
    let result = remove_at(&home, || reply_marker::apply(false).map(|_| ()));
    crate::legacy_migration::remove_hook_files_everywhere();
    result
}

fn remove_at(home: &Path, marker: impl FnOnce() -> Result<(), String>) -> Result<(), String> {
    let results = [
        remove_codex_hooks(&home.join(".codex/config.toml")),
        remove_claude_code_hooks(&home.join(".claude/settings.json")),
        marker(),
    ];
    super::hook_migration::finish(results.into_iter().filter_map(Result::err).collect())
}

pub(super) fn read_config(path: &Path) -> Result<Option<String>, String> {
    match fs::read_to_string(path) {
        Ok(content) => Ok(Some(content)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("Cannot check hooks in {}: {error}", path.display())),
    }
}

fn unremoved(path: &Path) -> String {
    format!("Could not safely remove Fly Island hooks from {}. Check the hook entries manually.", path.display())
}

pub(super) fn remove_codex_hooks(path: &Path) -> Result<(), String> {
    let Some(content) = read_config(path)? else { return Ok(()) };
    let Some(next) = remove_managed_codex_hook_block(&content) else {
        // A broken file without our commands does not need repair during removal.
        if super::codex_hooks::may_have_codex_hooks(&content) {
            return Err(unremoved(path));
        }
        return Ok(());
    };
    if next == content {
        return Ok(());
    }
    let mut next = next.trim_end().to_string();
    if !next.is_empty() {
        next.push('\n');
    }
    write_text_file(path, &next)
}

pub(super) fn remove_claude_code_hooks(path: &Path) -> Result<(), String> {
    let Some(content) = read_config(path)? else { return Ok(()) };
    let Ok(mut config) = serde_json::from_str::<Value>(&content) else {
        return if crate::legacy_migration::contains_managed_hook_signature(&content) {
            Err(unremoved(path))
        } else {
            Ok(())
        };
    };
    if config.get("hooks").and_then(Value::as_object).is_some_and(super::claude_hooks::ambiguous_hooks) {
        return Err(unremoved(path));
    }
    let changed = without_island_hooks(&mut config);
    if config.get("hooks").is_some_and(value_contains_fly_island_hook_signature) {
        return Err(unremoved(path));
    }
    if !changed {
        return Ok(());
    }
    let json = serde_json::to_string_pretty(&config)
        .map_err(|error| format!("Failed to serialize Claude Code settings.json: {error}"))?;
    write_text_file(path, &json)
}

/// Takes the island's entries out of `config["hooks"]`, dropping an event the island's entries
/// were all of, and `hooks` itself once nothing is left. Returns whether anything changed.
pub(super) fn without_island_hooks(config: &mut Value) -> bool {
    let Some(root) = config.as_object_mut() else {
        return false;
    };
    let Some(Value::Object(hooks)) = root.get_mut("hooks") else {
        return false;
    };
    let ours: Vec<String> = hooks
        .iter()
        .filter(|(_, entries)| {
            matches!(entries, Value::Array(list) if list.iter().any(value_contains_fly_island_hook_signature))
        })
        .map(|(name, _)| name.clone())
        .collect();
    if ours.is_empty() {
        return false;
    }
    for name in ours {
        let kept: Vec<Value> = match hooks.remove(&name) {
            Some(Value::Array(entries)) => entries.into_iter().filter_map(remove_managed_claude_code_hooks).collect(),
            _ => Vec::new(),
        };
        if !kept.is_empty() {
            hooks.insert(name, Value::Array(kept));
        }
    }
    if hooks.is_empty() {
        root.remove("hooks");
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_the_island_hooks_come_out_of_claude_settings() {
        let ours = super::super::claude_hooks::claude_code_status_hook_entry(
            Path::new("C:/Users/me/AppData/Roaming/com.flyisland.app/fly-island-agent-status.ps1"),
            "completed",
        );
        let mut config = json!({
            "model": "opus",
            "hooks": {
                "Stop": [ours.clone(), { "hooks": [{ "type": "command", "command": "my-own.sh" }] }],
                "SessionStart": [ours],
                "PreToolUse": [{ "hooks": [{ "type": "command", "command": "lint.sh" }] }]
            }
        });
        assert!(without_island_hooks(&mut config));
        assert_eq!(config["model"], "opus");
        assert!(config["hooks"].get("SessionStart").is_none());
        assert_eq!(config["hooks"]["Stop"].as_array().map(Vec::len), Some(1));
        assert_eq!(config["hooks"]["PreToolUse"].as_array().map(Vec::len), Some(1));
        assert!(!without_island_hooks(&mut config));
    }

    #[test]
    fn hooks_go_once_the_island_was_all_there_was() {
        let ours = super::super::claude_hooks::claude_code_status_hook_entry(Path::new("fly-island-agent-status.ps1"), "completed");
        let mut config = json!({ "hooks": { "Stop": [ours] } });
        assert!(without_island_hooks(&mut config));
        assert_eq!(config, json!({}));
    }

    fn fixture() -> std::path::PathBuf {
        use std::time::{SystemTime, UNIX_EPOCH};
        let stamp = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let home = std::env::temp_dir().join(format!("uninstall-hooks-{}-{stamp}", std::process::id()));
        fs::create_dir_all(home.join(".codex")).unwrap();
        fs::create_dir_all(home.join(".claude")).unwrap();
        home
    }

    #[test]
    fn interactive_cleanup_warns_only_on_failure_and_never_for_updates() {
        for (args, code, warnings) in [
            (vec![], None, 0), (vec![ARG, "--update"], Some(0), 0),
            (vec![ARG, "/S"], Some(1), 0), (vec![ARG], Some(1), 1),
        ] {
            let args = args.into_iter().map(String::from).collect::<Vec<_>>();
            let count = std::cell::Cell::new(0);
            let result = cleanup_exit_code(&args, || {
                assert_eq!(code, Some(1));
                Err("config.toml".into())
            }, |_, text| {
                assert!(text.contains("config.toml") && text.contains("Back up"));
                count.set(count.get() + 1);
            });
            assert_eq!(result, code);
            assert_eq!(count.get(), warnings);
        }
        assert_eq!(cleanup_exit_code(&[ARG.into()], || Ok(()), |_, _| panic!("clean")), Some(0));
    }

    #[test]
    fn an_ambiguous_codex_hook_does_not_block_claude_or_marker_cleanup() {
        let home = fixture();
        let codex = home.join(".codex/config.toml");
        let claude = home.join(".claude/settings.json");
        let signature = "fly-island-agent-status.ps1";
        let custom = json!({"command":"my-own", "statusMessage":signature});
        let mixed = json!({"hooks":{"Stop":[{"hooks":[custom.clone(),{"command":signature}]}]}});
        let (_, old) = crate::legacy_migration::legacy_hook_parts();
        for text in [
            r#"[[hooks.Stop]]
matcher='mine'
[[hooks.Stop.hooks]]
command="fly\u002disland-agent-status.ps1""#.to_string(),
            format!("[[hooks.Stop]]\nmatcher='mine'\n[[hooks.Stop.hooks]]\ncommand='{signature}'"),
            format!("[[hooks.Stop]]\n[[hooks.Stop.hooks]]\ncommand='{signature}'\ncwd='mine'"),
            format!("[[hooks.Stop]]\n[[hooks.Stop.hooks]]\ncommand='{signature}'\n# END Fly Island Agent Status Hooks\nprivate='mine'"),
            format!("[[hooks.Stop]]\nmatcher='mine'\n[[hooks.Stop.hooks]]\ncommand='{old}status.ps1'"),
            format!("hooks = {{ Stop = [{{ hooks = [{{command='{signature}'}}] }}] }}"),
            format!("broken=\n[[hooks.Stop]]\n[[hooks.Stop.hooks]]\ncommand='{signature}'"),
        ] {
            fs::write(&codex, &text).unwrap();
            fs::write(&claude, mixed.to_string()).unwrap();
            let marker = std::cell::Cell::new(false);
            let error = remove_at(&home, || { marker.set(true); Ok(()) }).unwrap_err();
            assert!(error.contains("config.toml") && !error.contains("mine"));
            assert!(!error.contains("settings.json"));
            assert_eq!(fs::read_to_string(&codex).unwrap(), text);
            let clean: Value = serde_json::from_slice(&fs::read(&claude).unwrap()).unwrap();
            assert_eq!(clean["hooks"]["Stop"][0]["hooks"], json!([custom]));
            assert!(marker.get());
            remove_claude_code_hooks(&claude).unwrap();
        }
        fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn absence_unrelated_damage_and_unreadable_configs_are_distinguished() {
        let home = fixture();
        let codex = home.join(".codex/config.toml");
        let claude = home.join(".claude/settings.json");
        assert!(remove_at(&home, || Ok(())).is_ok());
        fs::write(&codex, "# fly-island-agent-status.ps1\nbad = '").unwrap();
        fs::write(&claude, r#"{"bad":"private""#).unwrap();
        assert!(remove_at(&home, || Ok(())).is_ok());
        for path in [&codex, &claude] {
            fs::write(path, [0xff, 0xfe]).unwrap();
        }
        let error = remove_at(&home, || Err("marker".into())).unwrap_err();
        assert!(error.contains("config.toml") && error.contains("settings.json") && error.contains("marker"));
        for path in [&codex, &claude] {
            assert_eq!(fs::read(path).unwrap(), [0xff, 0xfe]);
        }
        for json in [
            r#"{"hooks":{"Stop":[{"hooks":[{"command":"fly-island-agent-status.ps1","cwd":"mine"}]}]}}"#,
            r#"{"private":"mine","hooks":{"Stop":{"command":"fly-island-agent-status.ps1"}}}"#,
            r#"{"private":"mine","hooks":"fly-island-agent-status.ps1""#,
        ] {
            fs::write(&claude, json).unwrap();
            let error = remove_claude_code_hooks(&claude).unwrap_err();
            assert!(error.contains("settings.json") && !error.contains("mine"));
            assert_eq!(fs::read_to_string(&claude).unwrap(), json);
        }
        fs::remove_dir_all(home).unwrap();
    }
}
