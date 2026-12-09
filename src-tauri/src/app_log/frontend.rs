use serde::Deserialize;
use serde_json::{Map, Value};

use super::{event, Category};

#[derive(Deserialize)]
pub(crate) struct FrontendDiagnostic {
    category: Category,
    name: String,
    fields: Map<String, Value>,
}

#[tauri::command]
pub(crate) fn record_diagnostic(window: tauri::Window, diagnostic: FrontendDiagnostic) {
    if window.label() != "main" { return; }
    if let (Category::Island, name) = (diagnostic.category, diagnostic.name.as_str()) {
        record_island(name, &diagnostic.fields);
    } else if let (Category::Startup, "settings") = (diagnostic.category, diagnostic.name.as_str()) {
        let settings = safe_settings(&diagnostic.fields);
        let values: Vec<_> = settings.iter().map(|(key, value)| (key.as_str(), value.as_str().map_or_else(|| value.to_string(), str::to_owned))).collect();
        let mut fields = vec![("reason", "webview_ready")];
        fields.extend(values.iter().map(|(key, value)| (*key, value.as_str())));
        event(Category::Startup, "settings", &fields);
    } else if let (Category::Startup, "builtin_plugin") = (diagnostic.category, diagnostic.name.as_str()) {
        let id = diagnostic.fields.get("id").and_then(Value::as_str);
        let enabled = diagnostic.fields.get("enabled").and_then(Value::as_bool);
        if let (Some(id @ ("dingtalk" | "feishu" | "wecom" | "cursor" | "kimiCode" | "zcode" | "hermes" | "clockWeather" | "calendarMarks")), Some(enabled)) = (id, enabled) {
            event(Category::Startup, "builtin_plugin", &[("reason", "webview_ready"), ("id", id), ("version", env!("CARGO_PKG_VERSION")), ("enabled", &enabled.to_string())]);
        }
    }
}

fn record_island(name: &str, fields: &Map<String, Value>) {
    let value = |key| fields.get(key).and_then(Value::as_str).unwrap_or_default();
    let reason = value("reason");
    const MODES: &[&str] = &["collapsed", "expanded", "tucked", "peek"];
    match name {
        "mode" if matches!(reason, "launch" | "click" | "hover" | "hover_leave" | "idle_timer" | "game_mode" | "browser"
            | "minimize_button" | "message" | "keep_visible" | "peek_timeout" | "preview" | "shortcut" | "focus_lost") => {
            let from = value("from");
            let to = value("to");
            if (from == "none" || MODES.contains(&from)) && MODES.contains(&to) {
                event(Category::Island, "mode", &[("reason", reason), ("from", from), ("to", to)]);
            }
        }
        "browser_auto_tuck" if matches!(reason, "tucked" | "took_over_idle_tuck" | "skipped_already_tucked"
            | "blocked_message_preview" | "blocked_unseen_message" | "blocked_settings_preview" | "blocked_game"
            | "waiting_hover" | "revealed_browser_left" | "revealed_disabled" | "disabled") => {
            event(Category::Island, "browser_auto_tuck", &[("reason", reason)]);
        }
        "tuck_blocked" if matches!(reason, "keep_visible_agent" | "keep_visible_music" | "keep_visible_lyrics" | "keep_visible_todo" | "keep_visible_unseen_message" | "panel_preview" | "picker_open" | "message") => {
            event(Category::Island, "tuck_blocked", &[("reason", reason)]);
        }
        "collapse_blocked" if reason == "editing_or_picker" => event(Category::Island, "collapse_blocked", &[("reason", reason)]),
        "peek_blocked" if reason == "game_mode" => event(Category::Island, "peek_blocked", &[("reason", reason)]),
        _ => {}
    }
}

pub(super) fn safe_settings(settings: &Map<String, Value>) -> Map<String, Value> {
    let mut safe = Map::new();
    for key in ["autoTuck", "autoTuckRetract", "collapsedAutoWidth", "gameAutoTuck", "gameDoNotDisturb", "keepVisibleWhileAgentRunning", "keepVisibleWhileLyrics", "keepVisibleWhileTodoRunning", "keepVisibleWhileUnseenMessages", "breatheTuckedLineForUnseen", "revealOnMessage"] {
        if let Some(value) = settings.get(key).and_then(Value::as_bool) { safe.insert(key.into(), value.into()); }
    }
    for (key, max) in [("islandFontPercent", 300), ("collapsedWidth", 4096), ("tuckDelaySeconds", 120), ("tuckEdgeHeight", 256), ("autoTuckRetractDelayMs", 120_000)] {
        if let Some(value) = settings.get(key).and_then(Value::as_u64).filter(|value| *value <= max) { safe.insert(key.into(), value.into()); }
    }
    for (key, choices) in [
        ("tuckStyle", &["edge", "line", "hidden"][..]), ("minimizeAction", &["tray", "tuck"]),
        ("islandMonitor", &["primary", "cursor", "foreground"]), ("expandTrigger", &["click", "hover"]),
        ("islandShape", &["notch", "capsule"]), ("material", &["classic", "liquidGlass", "frostedGlass"]),
    ] {
        if let Some(value) = settings.get(key).and_then(Value::as_str).filter(|value| choices.contains(value)) { safe.insert(key.into(), value.into()); }
    }
    safe
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_export_uses_an_allowlist_with_value_validation() {
        let raw = serde_json::json!({ "autoTuck": true, "collapsedWidth": 240, "tuckStyle": "line",
            "expandTrigger": "SECRET", "fontName": "C:\\Users\\Ada\\private", "token": "SECRET", "todo": "PRIVATE" });
        assert_eq!(safe_settings(raw.as_object().unwrap()), serde_json::json!({ "autoTuck": true, "collapsedWidth": 240, "tuckStyle": "line" }).as_object().unwrap().clone());
    }

    #[test]
    fn unseen_message_settings_only_accept_booleans() {
        let raw = serde_json::json!({ "keepVisibleWhileUnseenMessages": true, "breatheTuckedLineForUnseen": false, "hasUnseenMessages": true });
        assert_eq!(safe_settings(raw.as_object().unwrap()), serde_json::json!({ "keepVisibleWhileUnseenMessages": true, "breatheTuckedLineForUnseen": false }).as_object().unwrap().clone());
        let invalid = serde_json::json!({ "keepVisibleWhileUnseenMessages": "true", "breatheTuckedLineForUnseen": 1 });
        assert!(safe_settings(invalid.as_object().unwrap()).is_empty());
    }
}
