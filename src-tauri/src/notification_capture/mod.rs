//! Opt-in local history for notifications from selected Windows apps.

use base64::Engine as _;
use serde::{Deserialize, Serialize};
use std::sync::{mpsc, Mutex};
use tauri::{AppHandle, Emitter, Manager};

const EVENT: &str = "notification-capture-changed";
const CONFIG_FILE: &str = "notification-capture.json";
const HISTORY_FILE: &str = "notification-history.json";
const DEFAULT_CAPTURE_SOUND: &str = "agent";

#[derive(Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct AppRule {
    pub app_id: String,
    pub capture: bool,
    #[serde(default)]
    pub capture_sound: Option<String>,
    pub keywords: Vec<String>,
}

#[derive(Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct Config {
    pub enabled: bool,
    pub capture_sound: String,
    pub apps: Vec<AppRule>,
}

impl Default for Config {
    fn default() -> Self {
        Self { enabled: false, capture_sound: DEFAULT_CAPTURE_SOUND.into(), apps: Vec::new() }
    }
}

impl Config {
    fn normalize_sounds(mut self) -> Self {
        self.capture_sound = valid_sound(&self.capture_sound).unwrap_or(DEFAULT_CAPTURE_SOUND).into();
        for rule in &mut self.apps {
            rule.capture_sound = rule.capture_sound.as_deref().and_then(valid_sound).map(str::to_owned);
        }
        self
    }
}

fn valid_sound(mode: &str) -> Option<&str> {
    let mode = mode.trim();
    matches!(mode, "agent" | "custom" | "off").then_some(mode)
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Captured {
    pub id: String,
    pub app_id: String,
    pub title: String,
    pub body: String,
    pub created_at: i64,
    pub filtered: bool,
}

#[derive(Default)]
struct State {
    config: Config,
    items: Vec<Captured>,
    seen: std::collections::HashSet<String>,
    active_since: i64,
}

static STATE: std::sync::LazyLock<Mutex<State>> =
    std::sync::LazyLock::new(|| Mutex::new(State::default()));
static APP: std::sync::OnceLock<AppHandle> = std::sync::OnceLock::new();
static WAKE: std::sync::OnceLock<mpsc::SyncSender<()>> = std::sync::OnceLock::new();

fn config_path(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path().app_data_dir().ok().map(|d| d.join(CONFIG_FILE))
}

fn history_path(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path().app_data_dir().ok().map(|d| d.join(HISTORY_FILE))
}

fn load_history(app: &AppHandle) -> Vec<Captured> {
    history_path(app)
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_json<T: Serialize + ?Sized>(path: std::path::PathBuf, value: &T) -> Result<(), String> {
    let directory = path.parent().ok_or("App data directory is unavailable.")?;
    std::fs::create_dir_all(directory).map_err(|error| error.to_string())?;
    let temp = path.with_extension("tmp");
    let data = serde_json::to_vec(value).map_err(|error| error.to_string())?;
    std::fs::write(&temp, data)
        .and_then(|()| std::fs::rename(temp, path))
        .map_err(|error| error.to_string())
}

fn save_history(app: &AppHandle, items: &[Captured]) -> Result<(), String> {
    save_json(
        history_path(app).ok_or("App data directory is unavailable.")?,
        items,
    )
}

fn load_config(app: &AppHandle) -> Config {
    config_path(app)
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .map(Config::normalize_sounds)
        .unwrap_or_default()
}

/// A readable label for browser notifications and classic executable paths.
fn display_name(app_id: &str) -> String {
    if app_id.eq_ignore_ascii_case("qq") {
        return "QQ".into();
    }
    if app_id.eq_ignore_ascii_case("wechat") || app_id.eq_ignore_ascii_case("weixin") {
        return "微信".into();
    }
    if let Some(origin) = app_id.split_once('!').map(|(_, origin)| origin) {
        if let Ok(url) = reqwest::Url::parse(origin) {
            if let Some(host) = url.host_str() {
                return match url.scheme() {
                    "https" | "http" => host.to_string(),
                    scheme => format!("{scheme}://{host}"),
                };
            }
        }
    }
    // Path-like AUMIDs (classic apps) appear in Settings under their executable base name.
    if app_id.contains('/')
        || app_id.contains('\\')
        || app_id.to_ascii_lowercase().ends_with(".exe")
    {
        let base = app_id.rsplit(['/', '\\']).next().unwrap_or(app_id);
        let name = if base.to_ascii_lowercase().ends_with(".exe") {
            &base[..base.len() - 4]
        } else {
            base
        };
        if !name.trim().is_empty() {
            return name.trim().to_string();
        }
    }
    app_id.to_string()
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppEntry {
    pub app_id: String,
    pub name: String,
}

/// Known notification apps with friendly display names, for the capture picker.
#[tauri::command]
pub fn list_notification_app_entries() -> Vec<AppEntry> {
    let mut v = crate::win32::registry::subkeys(
        windows::Win32::System::Registry::HKEY_CURRENT_USER,
        "Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings",
    );
    v.retain(|s| !s.starts_with("NotifyIconGeneratedAumid"));
    v.sort();
    v.dedup();
    v.into_iter()
        .map(|app_id| AppEntry {
            name: display_name(&app_id),
            app_id,
        })
        .collect()
}

pub fn init(app: &AppHandle) {
    if APP.set(app.clone()).is_err() {
        return;
    }
    if let Ok(mut s) = STATE.lock() {
        s.config = load_config(app);
        s.items = load_history(app);
        s.items.truncate(200);
        s.active_since = now();
    }
    let (wake, receiver) = mpsc::sync_channel(1);
    let _ = WAKE.set(wake.clone());
    std::thread::Builder::new()
        .name("notification-capture".into())
        .spawn(move || poll(wake, receiver))
        .ok();
}

fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64)
}

fn same_recent_notification(
    items: &[Captured],
    toast: &crate::win32::notification_access::ToastInfo,
) -> bool {
    items.iter().any(|item| {
        item.app_id.eq_ignore_ascii_case(&toast.app_id)
            && item.title == toast.title
            && item.body == toast.body
            && item.created_at.abs_diff(toast.created_at) <= 2_000
    })
}

fn recompute_filtered(items: &mut [Captured], config: &Config) -> bool {
    let mut changed = false;
    for item in items.iter_mut() {
        let filtered = config.enabled
            && config
                .apps
                .iter()
                .find(|a| a.capture && a.app_id.eq_ignore_ascii_case(&item.app_id))
                .is_some_and(|rule| {
                    let text = format!("{} {}", item.title, item.body).to_lowercase();
                    rule.keywords
                        .iter()
                        .any(|k| !k.trim().is_empty() && text.contains(&k.to_lowercase()))
                });
        changed |= item.filtered != filtered;
        item.filtered = filtered;
    }
    changed
}

fn poll(wake: mpsc::SyncSender<()>, receiver: mpsc::Receiver<()>) {
    use crate::win32::notification_access::{read_toasts_for_apps, ToastListener, TOAST_RETRY_INTERVAL};
    let mut listener: Option<ToastListener> = None;
    let mut wait = false;
    let mut listening = false;
    loop {
        if wait {
            let connected = match listener.as_mut() {
                Some(client) => client.wait_for_refresh(&receiver, listening),
                None => receiver.recv_timeout(TOAST_RETRY_INTERVAL) != Err(mpsc::RecvTimeoutError::Disconnected),
            };
            if !connected {
                return;
            }
        }
        wait = true;
        let apps = STATE
            .lock()
            .map(|state| {
                if !state.config.enabled {
                    return Vec::new();
                }
                state
                    .config
                    .apps
                    .iter()
                    .filter(|rule| rule.capture)
                    .map(|rule| rule.app_id.clone())
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        if apps.is_empty() {
            listener = None;
            if receiver.recv().is_err() {
                return;
            }
            wait = false;
            continue;
        }
        if listener.is_none() {
            listener = ToastListener::open().ok();
        }
        let Some(client) = listener.as_mut() else { continue };
        let mut toasts = match read_toasts_for_apps(client, &apps) {
            Ok(Some(toasts)) => toasts,
            Ok(None) => {
                listening = false;
                continue;
            }
            Err(_) => {
                listener = None;
                continue;
            }
        };
        listening = true;
        client.subscribe(wake.clone());
        toasts.sort_by_key(|toast| toast.created_at);
        let mut changed = false;
        let mut sound_pending = false;
        {
            let Ok(mut s) = STATE.lock() else { continue };
            if !s.config.enabled {
                continue;
            }
            let mut seen = std::collections::HashSet::with_capacity(toasts.len());
            let mut new_items = Vec::new();
            for t in toasts {
                let id = format!("{}:{}:{}", t.app_id, t.id, t.created_at);
                if !seen.insert(id.clone())
                    || s.seen.contains(&id)
                    || t.created_at <= s.active_since
                {
                    continue;
                }
                let rule = s
                    .config
                    .apps
                    .iter()
                    .find(|a| a.app_id.eq_ignore_ascii_case(&t.app_id))
                    .cloned();
                let Some(rule) = rule else { continue };
                if !rule.capture {
                    continue;
                }
                let text = format!("{} {}", t.title, t.body).to_lowercase();
                let filtered = rule
                    .keywords
                    .iter()
                    .any(|k| !k.trim().is_empty() && text.contains(&k.to_lowercase()));
                if same_recent_notification(&new_items, &t)
                    || same_recent_notification(&s.items, &t)
                {
                    continue;
                }
                sound_pending |= !filtered
                    && rule.capture_sound.as_deref().unwrap_or(&s.config.capture_sound) != "off";
                new_items.push(Captured {
                    id,
                    app_id: t.app_id,
                    title: t.title,
                    body: t.body,
                    created_at: t.created_at,
                    filtered,
                });
                changed = true;
            }
            if changed {
                new_items.extend(s.items.iter().cloned());
                new_items.sort_by_key(|item| std::cmp::Reverse(item.created_at));
                new_items.truncate(200);
                if let Some(app) = APP.get() {
                    if let Err(error) = save_history(app, &new_items) {
                        eprintln!("could not save notification history: {error}");
                        continue;
                    }
                }
                s.items = new_items;
            }
            s.seen = seen;
        }
        if let Some(app) = APP.get().filter(|_| changed) {
            // The main page plays the capture sound, including while the island is hidden.
            if sound_pending {
                crate::island::wake_island_webview(app);
            }
            let _ = app.emit(EVENT, ());
        }
    }
}

#[tauri::command]
pub fn get_notification_capture_config() -> Config {
    STATE.lock().map(|s| s.config.clone()).unwrap_or_default()
}

#[tauri::command]
pub async fn set_notification_capture_config(
    app: AppHandle,
    mut config: Config,
) -> Result<(), String> {
    if config.apps.len() > 256 {
        return Err("Too many notification rules.".into());
    }
    config = config.normalize_sounds();
    for rule in &mut config.apps {
        rule.keywords = rule
            .keywords
            .iter()
            .map(|word| word.trim())
            .filter(|word| !word.is_empty())
            .take(100)
            .map(|word| word.chars().take(128).collect())
            .collect();
    }
    if config.enabled && !get_notification_capture_config().enabled {
        use windows::UI::Notifications::Management::UserNotificationListenerAccessStatus as Access;
        if crate::win32::notification_access::request(&app).await? != Access::Allowed {
            return Err(
                "Allow Fly Island to access Windows notifications in Windows Settings.".into(),
            );
        }
    }
    let mut state = STATE.lock().map_err(|error| error.to_string())?;
    if state.config == config {
        return Ok(());
    }
    save_json(
        config_path(&app).ok_or("App data directory is unavailable.")?,
        &config,
    )?;
    if state.config.enabled != config.enabled {
        state.active_since = now();
        state.seen.clear();
    }
    state.config = config;
    let config_snapshot = state.config.clone();
    if recompute_filtered(&mut state.items, &config_snapshot) {
        let _ = save_history(&app, &state.items);
    }
    drop(state);
    if let Some(wake) = WAKE.get() {
        let _ = wake.try_send(());
    }
    let _ = app.emit(EVENT, ());
    Ok(())
}

/// Stores a user-uploaded capture notification sound (raw base64 or data URL).
#[tauri::command]
pub fn import_capture_sound(app: AppHandle, data: String) -> Result<(), String> {
    let (mime, b64) = match data.strip_prefix("data:") {
        Some(rest) => {
            let (m, b) = rest.split_once(";base64,").ok_or("无效的音频数据")?;
            (m.to_string(), b.to_string())
        }
        None => ("audio/mpeg".to_string(), data),
    };
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64.trim())
        .map_err(|e| format!("音频解码失败：{e}"))?;
    if bytes.is_empty() || bytes.len() > 16 * 1024 * 1024 {
        return Err("音频为空或超过 16MB".into());
    }
    let ext = match mime.as_str() {
        "audio/wav" | "audio/x-wav" => "wav",
        "audio/ogg" => "ogg",
        "audio/mp4" | "audio/x-m4a" => "m4a",
        "audio/flac" => "flac",
        _ => "mp3",
    };
    let d = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    for old in ["mp3", "wav", "ogg", "m4a", "flac"] {
        let _ = std::fs::remove_file(d.join(format!("capture-sound.{old}")));
    }
    std::fs::write(d.join(format!("capture-sound.{ext}")), bytes).map_err(|e| e.to_string())
}

/// The uploaded capture sound as a data URL, if any.
#[tauri::command]
pub fn read_capture_sound(app: AppHandle) -> Option<String> {
    let d = app.path().app_data_dir().ok()?;
    for (ext, mime) in [
        ("mp3", "audio/mpeg"),
        ("wav", "audio/wav"),
        ("ogg", "audio/ogg"),
        ("m4a", "audio/mp4"),
        ("flac", "audio/flac"),
    ] {
        if let Ok(bytes) = std::fs::read(d.join(format!("capture-sound.{ext}"))) {
            return Some(format!(
                "data:{mime};base64,{}",
                base64::engine::general_purpose::STANDARD.encode(bytes)
            ));
        }
    }
    None
}

/// All captured notifications (filtered or not), newest first, persisted across restarts.
#[tauri::command]
pub fn get_notification_history() -> Vec<Captured> {
    STATE.lock().map(|s| s.items.clone()).unwrap_or_default()
}

fn retain_history(app: &AppHandle, keep: impl Fn(&Captured) -> bool) -> Result<(), String> {
    let mut state = STATE.lock().map_err(|error| error.to_string())?;
    let items = state
        .items
        .iter()
        .filter(|item| keep(item))
        .cloned()
        .collect::<Vec<_>>();
    save_history(app, &items)?;
    state.items = items;
    drop(state);
    let _ = app.emit(EVENT, ());
    Ok(())
}

#[tauri::command]
pub async fn clear_notification_history(app: AppHandle) -> Result<(), String> {
    retain_history(&app, |_| false)
}
#[tauri::command]
pub fn get_captured_notifications(filtered: bool) -> Vec<Captured> {
    STATE
        .lock()
        .map(|s| {
            s.items
                .iter()
                .filter(|i| i.filtered == filtered)
                .cloned()
                .collect()
        })
        .unwrap_or_default()
}

#[tauri::command]
pub async fn clear_filtered_notifications(app: AppHandle) -> Result<(), String> {
    retain_history(&app, |item| !item.filtered)
}

#[tauri::command]
pub async fn remove_captured_notification(app: AppHandle, id: String) -> Result<(), String> {
    retain_history(&app, |item| item.id != id)
}

macro_rules! tauri_commands {
    ($next:ident [$($done:tt)*] $($rest:tt)*) => {
        $next!([$($done)*
            crate::notification_capture::get_notification_capture_config,
            crate::notification_capture::set_notification_capture_config,
            crate::notification_capture::get_captured_notifications,
            crate::notification_capture::clear_filtered_notifications,
            crate::notification_capture::remove_captured_notification,
            crate::notification_capture::list_notification_app_entries,
            crate::notification_capture::import_capture_sound,
            crate::notification_capture::read_capture_sound,
            crate::notification_capture::get_notification_history,
            crate::notification_capture::clear_notification_history,
        ] $($rest)*)
    };
}
pub(crate) use tauri_commands;

#[cfg(test)]
mod tests {
    use super::{display_name, recompute_filtered, same_recent_notification, AppRule, Captured, Config};
    use crate::win32::notification_access::ToastInfo;

    #[test]
    fn browser_notification_ids_with_trailing_slashes_have_labels() {
        let prefix = "Microsoft.MicrosoftEdge.Stable_8wekyb3d8bbwe!";
        assert_eq!(display_name(&format!("{prefix}https://example.com/")), "example.com");
        assert_eq!(display_name(&format!("{prefix}chrome-extension://abc/")), "chrome-extension://abc");
        assert_eq!(display_name(r"C:\Program Files\Player\Player.EXE"), "Player");
        assert_eq!(display_name(r"C:\App\"), r"C:\App\");
    }

    #[test]
    fn legacy_empty_capture_sound_uses_the_default_and_explicit_off_is_preserved() {
        assert_eq!(Config::default().capture_sound, "agent");
        let missing: Config = serde_json::from_str(r#"{"enabled":true}"#).unwrap();
        assert_eq!(missing.capture_sound, "agent");
        let empty: Config = serde_json::from_str(r#"{"captureSound":"", "apps":[{"captureSound":""},{"captureSound":"off"}]}"#).unwrap();
        let normalized = empty.normalize_sounds();
        assert_eq!(normalized.capture_sound, "agent");
        assert_eq!(normalized.apps[0].capture_sound, None);
        assert_eq!(normalized.apps[1].capture_sound.as_deref(), Some("off"));
        let muted: Config = serde_json::from_str(r#"{"captureSound":"off"}"#).unwrap();
        assert_eq!(muted.normalize_sounds().capture_sound, "off");
    }

    #[test]
    fn merges_only_matching_content_within_two_seconds() {
        let items = [Captured {
            id: "example:1:10000".into(),
            app_id: "Example".into(),
            title: "Update".into(),
            body: "Up to date".into(),
            created_at: 10_000,
            filtered: false,
        }];
        let mut toast = ToastInfo {
            id: 2,
            app_id: "example".into(),
            title: "Update".into(),
            body: "Up to date".into(),
            created_at: 12_000,
        };
        assert!(same_recent_notification(&items, &toast));
        toast.created_at += 1;
        assert!(!same_recent_notification(&items, &toast));
        toast.created_at = 10_000;
        toast.app_id = "other".into();
        assert!(!same_recent_notification(&items, &toast));
        toast.app_id = "example".into();
        toast.body = "Update available".into();
        assert!(!same_recent_notification(&items, &toast));
    }

    #[test]
    fn recompute_filtered_clears_stale_flags_when_rule_removed_or_disabled() {
        let mut items = vec![Captured {
            id: "qq:1:1000".into(),
            app_id: "QQ".into(),
            title: "Promo".into(),
            body: "Sale".into(),
            created_at: 1_000,
            filtered: false,
        }];
        let mut config = Config {
            enabled: true,
            capture_sound: "off".into(),
            apps: vec![AppRule {
                app_id: "qq".into(),
                capture: true,
                capture_sound: None,
                keywords: vec!["promo".into()],
            }],
        };
        assert!(recompute_filtered(&mut items, &config));
        assert!(items[0].filtered);
        assert!(!recompute_filtered(&mut items, &config));
        config.apps[0].capture = false;
        assert!(recompute_filtered(&mut items, &config));
        assert!(!items[0].filtered);
        config.apps[0].capture = true;
        config.enabled = false;
        assert!(!recompute_filtered(&mut items, &config));
        assert!(!items[0].filtered);
    }
}
