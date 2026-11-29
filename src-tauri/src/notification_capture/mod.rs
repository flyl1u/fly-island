//! General notification capture: read toasts from any app, show them on the island, and link the
//! per-app intercept / sound switches to the real Windows Settings toggles (show banner / play
//! sound) via UI automation, which is the only mechanism that actually takes effect on Windows 11.

use std::os::windows::process::CommandExt;
use std::sync::Mutex;
use std::time::Duration;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

const EVENT: &str = "notification-capture-changed";
const CONFIG_FILE: &str = "notification-capture.json";
const TOGGLES_SCRIPT: &str = include_str!("set-notification-toggles.ps1");
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn default_true() -> bool { true }

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct AppRule { pub app_id: String, pub capture: bool, pub intercept: bool, #[serde(default = "default_true")] pub sound: bool, pub keywords: Vec<String> }

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Config { pub enabled: bool, pub apps: Vec<AppRule> }

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Captured { pub id: String, pub app_id: String, pub title: String, pub body: String, pub created_at: i64, pub filtered: bool }

#[derive(Default)]
struct State { config: Config, items: Vec<Captured>, seen: Vec<u32>, applied: Vec<(String, bool, bool)> }

static STATE: Mutex<State> = Mutex::new(State { config: Config { enabled: false, apps: Vec::new() }, items: Vec::new(), seen: Vec::new(), applied: Vec::new() });
static APP: std::sync::OnceLock<AppHandle> = std::sync::OnceLock::new();

fn config_path(app: &AppHandle) -> Option<std::path::PathBuf> { app.path().app_data_dir().ok().map(|d| d.join(CONFIG_FILE)) }

fn load_config(app: &AppHandle) -> Config {
    config_path(app).and_then(|p| std::fs::read_to_string(p).ok()).and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

/// The display name Windows Settings shows for an app (UI automation matches on it).
fn display_name(app_id: &str) -> String {
    if app_id.eq_ignore_ascii_case("qq") { "QQ".into() }
    else if app_id.eq_ignore_ascii_case("wechat") || app_id.eq_ignore_ascii_case("weixin") { "微信".into() }
    else { app_id.to_string() }
}

/// Drive the real Settings toggles (banner / sound) for the given apps. Runs off the UI thread.
fn apply_toggles(changes: Vec<(String, bool, bool)>) {
    if changes.is_empty() { return; }
    std::thread::Builder::new().name("notif-toggles".into()).spawn(move || {
        let tmp = std::env::temp_dir().join("fly-island-set-notification-toggles.ps1");
        if std::fs::write(&tmp, TOGGLES_SCRIPT).is_err() { return; }
        for (app_id, banner_on, sound_on) in changes {
            let _ = std::process::Command::new("powershell.exe")
                .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"])
                .arg(&tmp)
                .arg("-AppName").arg(display_name(&app_id))
                .arg("-Banner").arg(if banner_on { "1" } else { "0" })
                .arg("-Sound").arg(if sound_on { "1" } else { "0" })
                .creation_flags(CREATE_NO_WINDOW)
                .output();
        }
    }).ok();
}

pub fn init(app: &AppHandle) {
    let _ = APP.set(app.clone());
    if let Ok(mut s) = STATE.lock() {
        s.config = load_config(app);
        s.applied = s.config.apps.iter().map(|a| (a.app_id.clone(), !a.intercept, a.sound)).collect();
    }
    std::thread::Builder::new().name("notification-capture".into()).spawn(poll).ok();
}

fn poll() {
    loop {
        std::thread::sleep(Duration::from_secs(2));
        let enabled = STATE.lock().map(|s| s.config.enabled).unwrap_or(false);
        if !enabled { continue; }
        let Ok(toasts) = crate::win32::notification_access::read_all_toasts() else { continue };
        let mut changed = false;
        {
            let Ok(mut s) = STATE.lock() else { continue };
            for t in toasts {
                if s.seen.contains(&t.id) { continue; } s.seen.push(t.id); if s.seen.len() > 2000 { s.seen.drain(0..1000); }
                let rule = s.config.apps.iter().find(|a| a.app_id.eq_ignore_ascii_case(&t.app_id)).cloned();
                let Some(rule) = rule else { continue };
                if !rule.capture { continue; }
                let text = format!("{} {}", t.title, t.body).to_lowercase();
                let filtered = rule.keywords.iter().any(|k| !k.trim().is_empty() && text.contains(&k.to_lowercase()));
                let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0);
                s.items.insert(0, Captured { id: format!("{}:{}", t.app_id, t.id), app_id: t.app_id.clone(), title: t.title, body: t.body, created_at: now, filtered });
                if s.items.len() > 200 { s.items.truncate(200); }
                changed = true;
            }
        }
        if changed { if let Some(app) = APP.get() { let _ = app.emit(EVENT, ()); } }
    }
}

#[tauri::command]
pub fn get_notification_capture_config() -> Config { STATE.lock().map(|s| s.config.clone()).unwrap_or_default() }

#[tauri::command]
pub fn set_notification_capture_config(app: AppHandle, config: Config) -> Result<(), String> {
    let mut changes = Vec::new();
    if let Ok(mut s) = STATE.lock() {
        for a in &config.apps {
            let banner_on = !a.intercept;
            let sound_on = a.sound;
            let prev = s.applied.iter().find(|(id, _, _)| id.eq_ignore_ascii_case(&a.app_id)).map(|(_, b, so)| (*b, *so));
            if prev != Some((banner_on, sound_on)) { changes.push((a.app_id.clone(), banner_on, sound_on)); }
            s.applied.retain(|(id, _, _)| !id.eq_ignore_ascii_case(&a.app_id));
            s.applied.push((a.app_id.clone(), banner_on, sound_on));
        }
        s.config = config.clone();
    }
    if let Some(p) = config_path(&app) { let _ = std::fs::write(p, serde_json::to_string(&config).map_err(|e| e.to_string())?); }
    apply_toggles(changes);
    Ok(())
}

#[tauri::command]
pub fn get_captured_notifications(filtered: bool) -> Vec<Captured> { STATE.lock().map(|s| s.items.iter().filter(|i| i.filtered == filtered).cloned().collect()).unwrap_or_default() }

#[tauri::command]
pub fn clear_filtered_notifications() { if let Ok(mut s) = STATE.lock() { s.items.retain(|i| !i.filtered); } }

#[tauri::command]
pub fn remove_captured_notification(id: String) { if let Ok(mut s) = STATE.lock() { s.items.retain(|i| i.id != id); } }


/// All apps that have a Windows notification settings entry (richer than current toasts),
/// so the capture picker can offer apps that are not showing a toast right now.
#[tauri::command]
pub fn list_known_notification_apps() -> Vec<String> {
    let mut v = crate::win32::registry::subkeys(
        windows::Win32::System::Registry::HKEY_CURRENT_USER,
        "Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings",
    );
    v.retain(|s| !s.starts_with("NotifyIconGeneratedAumid"));
    v.sort();
    v.dedup();
    v
}
#[tauri::command]
pub fn list_notification_apps() -> Vec<String> {
    crate::win32::notification_access::read_all_toasts().map(|t| { let mut v: Vec<String> = t.into_iter().map(|x| x.app_id).collect(); v.sort(); v.dedup(); v }).unwrap_or_default()
}

macro_rules! tauri_commands {
    ($next:ident [$($done:tt)*] $($rest:tt)*) => {
        $next!([$($done)*
            crate::notification_capture::get_notification_capture_config,
            crate::notification_capture::set_notification_capture_config,
            crate::notification_capture::get_captured_notifications,
            crate::notification_capture::clear_filtered_notifications,
            crate::notification_capture::remove_captured_notification,
            crate::notification_capture::list_notification_apps,
            crate::notification_capture::list_known_notification_apps,
        ] $($rest)*)
    };
}
pub(crate) use tauri_commands;