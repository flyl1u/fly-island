//! 截图快捷键：默认 Alt+A，可在设置里改。
//!
//! 独立线程的轻量原生窗口持有 `RegisterHotKey`；收到热键时立即接住前台权限，
//! 再启动截图 WebView。采图时真正隐藏覆盖层，复制完成后才恢复透明页面以交付 IPC。
//! 快捷键本身存在前端（`localStorage`），启动时由前端回填，和翻译一致。

use std::{
    sync::{atomic::{AtomicBool, Ordering}, mpsc, Mutex, OnceLock},
    thread,
    time::{Duration, Instant},
};

use tauri::AppHandle;
use windows::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    UI::WindowsAndMessaging::{WM_APP, WM_HOTKEY, WM_TIMER},
};

use crate::{
    clipboard_history::{parse_shortcut_binding, ShortcutBinding},
    win32::{
        hotkey,
        message_window::{self, WindowMessages},
    },
};

const HOTKEY_ID: i32 = 0x5301;
const REBIND_MESSAGE: u32 = WM_APP + 40;
const HIDE_ANCHOR: u32 = WM_APP + 41;
const WINDOW_CLASS: &str = "Fly Island Screenshot Hotkey";
const RELEASE_TIMER: usize = 0x5302;
static HELD: AtomicBool = AtomicBool::new(false);

type Pending = (Option<ShortcutBinding>, mpsc::Sender<Result<String, String>>);

static APP: OnceLock<AppHandle> = OnceLock::new();
static WINDOW: Mutex<Option<isize>> = Mutex::new(None);
static ACTIVE: Mutex<Option<ShortcutBinding>> = Mutex::new(None);
static PENDING: Mutex<Option<Pending>> = Mutex::new(None);
static STARTED: AtomicBool = AtomicBool::new(false);

/// 启动快捷键线程；失败只记录，不影响小岛其余功能。
pub(crate) fn init(app: &AppHandle) {
    let _ = APP.set(app.clone());
}

fn ensure_started() {
    if STARTED.swap(true, Ordering::AcqRel) { return; }
    thread::spawn(|| {
        if let Err(error) = run_loop() {
            eprintln!("failed to start the screenshot hotkey: {error}");
        }
        STARTED.store(false, Ordering::Release);
    });
}

/// 换一个快捷键；`""` 表示关闭。返回实际生效的按键描述。
#[tauri::command]
pub async fn set_screenshot_shortcut(shortcut: String) -> Result<String, String> {
    super::runtime::require_enabled()?;
    tauri::async_runtime::spawn_blocking(move || set_shortcut(shortcut)).await.map_err(|error| error.to_string())?
}

pub(crate) fn set_shortcut(shortcut: String) -> Result<String, String> {
    let binding = if shortcut.trim().is_empty() {
        None
    } else {
        Some(parse_shortcut_binding(&shortcut).ok_or_else(|| format!("无法识别快捷键：{shortcut}"))?)
    };
    if binding.is_none() && !STARTED.load(Ordering::Acquire) { return Ok(String::new()); }
    ensure_started();
    let hwnd = wait_for_window()?;
    let (sender, receiver) = mpsc::channel();
    {
        let mut pending = PENDING.lock().map_err(|error| error.to_string())?;
        if pending.is_some() {
            return Err("快捷键正在更新。".to_string());
        }
        *pending = Some((binding, sender));
    }
    if let Err(error) = message_window::post_message(HWND(hwnd as *mut _), REBIND_MESSAGE) {
        if let Ok(mut pending) = PENDING.lock() {
            *pending = None;
        }
        return Err(format!("无法更新快捷键：{error}"));
    }
    receiver
        .recv_timeout(Duration::from_secs(2))
        .map_err(|error| format!("快捷键更新超时：{error}"))?
}

fn wait_for_window() -> Result<isize, String> {
    let started = Instant::now();
    loop {
        if let Some(hwnd) = *WINDOW.lock().map_err(|error| error.to_string())? {
            return Ok(hwnd);
        }
        if started.elapsed() >= Duration::from_secs(2) {
            return Err("快捷键服务尚未准备好。".to_string());
        }
        thread::sleep(Duration::from_millis(25));
    }
}

fn run_loop() -> Result<(), String> {
    let instance = message_window::module_instance().map_err(|error| error.to_string())?;
    message_window::register_class::<ScreenshotHotkeyWindow>(instance, WINDOW_CLASS)
        .map_err(|_| "无法注册截图快捷键窗口。".to_string())?;
    let anchor = crate::win32::capture_activation::HotkeyAnchor::new(instance, WINDOW_CLASS)
        .map_err(|error| error.to_string())?;
    let hwnd = anchor.hwnd();
    if let Ok(mut window) = WINDOW.lock() {
        *window = Some(hwnd.0 as isize);
    }
    message_window::run_message_loop();
    let _ = hotkey::unregister(hwnd, HOTKEY_ID);
    Ok(())
}

fn apply_pending(hwnd: HWND) {
    let pending = PENDING.lock().ok().and_then(|mut value| value.take());
    let Some((binding, sender)) = pending else { return };
    hotkey::release_timer(hwnd, RELEASE_TIMER, false);
    let previous = ACTIVE.lock().ok().and_then(|mut value| value.take());
    if binding.as_ref().map(|value| &value.label) == previous.as_ref().map(|value| &value.label) {
        let label = previous.as_ref().map(|value| value.label.clone()).unwrap_or_default();
        prime_release_gate(hwnd,previous.as_ref(),true);
        if let Ok(mut active) = ACTIVE.lock() { *active = previous; }
        let _ = sender.send(Ok(label));
        return;
    }
    if previous.is_some() {
        let _ = hotkey::unregister(hwnd, HOTKEY_ID);
    }
    let Some(binding) = binding else {
        prime_release_gate(hwnd,None,false);
        let _ = sender.send(Ok(String::new()));
        return;
    };
    let result = hotkey::register_with_release_gate(hwnd, HOTKEY_ID, binding.modifiers, binding.key_code)
        .map(|()| binding.label.clone())
        .map_err(|error| format!("快捷键 {} 已被占用或无法注册：{error}", binding.label));
    let selected = if result.is_ok() { Some(binding) } else {
        previous.and_then(|old| hotkey::register_with_release_gate(hwnd, HOTKEY_ID, old.modifiers, old.key_code).ok().map(|()| old))
    };
    // Recording commits on keydown. Ignore that same held press and its repeats;
    // only a fresh press after keyup may open a fullscreen capture.
    prime_release_gate(hwnd,selected.as_ref(),result.is_err());
    if let Ok(mut active) = ACTIVE.lock() { *active = selected; }
    let _ = sender.send(result);
}

fn prime_release_gate(hwnd:HWND,binding:Option<&ShortcutBinding>,preserve:bool){
    let held=binding.is_some_and(|binding|hotkey::key_down(binding.key_code)||(preserve&&HELD.load(Ordering::Acquire)));
    HELD.store(held,Ordering::Release);hotkey::release_timer(hwnd,RELEASE_TIMER,held);
}

struct ScreenshotHotkeyWindow;

pub(super) fn release_activation() {
    if let Some(hwnd) = WINDOW.lock().ok().and_then(|window| *window) {
        let _ = message_window::post_message(HWND(hwnd as *mut _), HIDE_ANCHOR);
    }
}

impl WindowMessages for ScreenshotHotkeyWindow {
    fn handle(hwnd: HWND, message: u32, wparam: WPARAM, _: LPARAM) -> Option<LRESULT> {
        if message == WM_HOTKEY && wparam.0 == HOTKEY_ID as usize {
            if HELD.swap(true, Ordering::AcqRel) { return Some(LRESULT(0)); }
            hotkey::release_timer(hwnd, RELEASE_TIMER, true);
            eprintln!("screenshot hotkey pressed");
            if let Some(app) = APP.get() {
                match crate::screenshot::window::show_from_hotkey(app, hwnd) {
                    Ok(()) => eprintln!("screenshot overlay shown"),
                    Err(error) => eprintln!("failed to open the screenshot overlay: {error}"),
                }
            }
        } else if message == HIDE_ANCHOR {
            crate::win32::capture_activation::hide_anchor(hwnd);
            return Some(LRESULT(0));
        } else if message == REBIND_MESSAGE {
            apply_pending(hwnd);
        } else if message == WM_TIMER && wparam.0 == RELEASE_TIMER {
            let down = ACTIVE.lock().ok().and_then(|binding| binding.as_ref().map(|binding| hotkey::key_down(binding.key_code))).unwrap_or(false);
            if !down { HELD.store(false, Ordering::Release); hotkey::release_timer(hwnd, RELEASE_TIMER, false); }
            return Some(LRESULT(0));
        }
        None
    }
}

#[cfg(test)]
#[path = "hotkey_tests.rs"]
mod tests;
