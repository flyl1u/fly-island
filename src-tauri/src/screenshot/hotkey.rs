//! 截图快捷键：默认 Alt+A，可在设置里改。
//!
//! 和翻译快捷键同一套机制：一条独立线程上的消息窗口持有 `RegisterHotKey`，
//! 触发时在这条线程上立刻冻结屏幕（见 `window::show_overlay`），再通知覆盖层显示。
//! 截图期间额外注册 Esc：WebView 丢了键盘焦点时 Esc 仍然能退出。
//! 快捷键本身存在前端（`localStorage`），启动时由前端回填，和翻译一致。

use std::{
    sync::{atomic::{AtomicBool, Ordering}, mpsc, Mutex, OnceLock},
    thread,
    time::{Duration, Instant},
};

use tauri::AppHandle;
use windows::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    UI::WindowsAndMessaging::{WM_APP, WM_HOTKEY},
};

use crate::{
    clipboard_history::{parse_shortcut_binding, ShortcutBinding},
    win32::{
        hotkey,
        message_window::{self, WindowMessages},
    },
};

const HOTKEY_ID: i32 = 0x5301;
const ESCAPE_ID: i32 = 0x5302;
const REBIND_MESSAGE: u32 = WM_APP + 40;
const ESCAPE_ON: u32 = WM_APP + 41;
const ESCAPE_OFF: u32 = WM_APP + 42;
const VK_ESCAPE: u32 = 0x1B;
const WINDOW_CLASS: &str = "Fly Island Screenshot Hotkey";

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

/// 截图会话期间独占 Esc；关闭会话时归还。线程没起来时只启动它，这一轮退回页面里的 keydown。
pub(crate) fn set_escape(active: bool) {
    let hwnd = WINDOW.lock().ok().and_then(|value| *value);
    match hwnd {
        Some(hwnd) => {
            let _ = message_window::post_message(HWND(hwnd as *mut _), if active { ESCAPE_ON } else { ESCAPE_OFF });
        }
        None if active => ensure_started(),
        None => {}
    }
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
    let hwnd = message_window::create_message_only_window(instance, WINDOW_CLASS, "Fly Island Screenshot Hotkey")
        .map_err(|error| error.to_string())?;
    if let Ok(mut window) = WINDOW.lock() {
        *window = Some(hwnd.0 as isize);
    }
    message_window::run_message_loop();
    let _ = hotkey::unregister(hwnd, HOTKEY_ID);
    let _ = hotkey::unregister(hwnd, ESCAPE_ID);
    Ok(())
}

fn apply_pending(hwnd: HWND) {
    let pending = PENDING.lock().ok().and_then(|mut value| value.take());
    let Some((binding, sender)) = pending else { return };
    let previous = ACTIVE.lock().ok().and_then(|mut value| value.take());
    if binding.as_ref().map(|value| &value.label) == previous.as_ref().map(|value| &value.label) {
        let label = previous.as_ref().map(|value| value.label.clone()).unwrap_or_default();
        if let Ok(mut active) = ACTIVE.lock() { *active = previous; }
        let _ = sender.send(Ok(label));
        return;
    }
    if previous.is_some() {
        let _ = hotkey::unregister(hwnd, HOTKEY_ID);
    }
    let Some(binding) = binding else {
        let _ = sender.send(Ok(String::new()));
        return;
    };
    let result = hotkey::register(hwnd, HOTKEY_ID, binding.modifiers, binding.key_code)
        .map(|()| binding.label.clone())
        .map_err(|error| format!("快捷键 {} 已被占用或无法注册：{error}", binding.label));
    if let Ok(mut active) = ACTIVE.lock() {
        *active = if result.is_ok() {
            Some(binding)
        } else {
            previous.and_then(|old| hotkey::register(hwnd, HOTKEY_ID, old.modifiers, old.key_code).ok().map(|()| old))
        };
    }
    let _ = sender.send(result);
}

struct ScreenshotHotkeyWindow;

impl WindowMessages for ScreenshotHotkeyWindow {
    fn handle(hwnd: HWND, message: u32, wparam: WPARAM, _: LPARAM) -> Option<LRESULT> {
        if message == WM_HOTKEY && wparam.0 == HOTKEY_ID as usize {
            if let Some(app) = APP.get() {
                if let Err(error) = crate::screenshot::window::show_overlay(app) {
                    eprintln!("failed to open the screenshot overlay: {error}");
                }
            }
        } else if message == WM_HOTKEY && wparam.0 == ESCAPE_ID as usize {
            if let Some(app) = APP.get() { crate::screenshot::window::escape_pressed(app); }
        } else if message == ESCAPE_ON {
            // 被别的程序占用时注册失败，页面里的 keydown 仍然处理 Esc。
            let _ = hotkey::register(hwnd, ESCAPE_ID, 0, VK_ESCAPE);
        } else if message == ESCAPE_OFF {
            let _ = hotkey::unregister(hwnd, ESCAPE_ID);
        } else if message == REBIND_MESSAGE {
            apply_pending(hwnd);
        }
        None
    }
}
