//! 截图快捷键：默认 Alt+A，可在设置里改。
//!
//! 和翻译快捷键同一套机制：一条独立线程上的消息窗口持有 `RegisterHotKey`，
//! 触发时在这条线程上立刻冻结屏幕（见 `window::show_overlay`），再通知覆盖层显示。
//! 截图期间额外注册 Esc：WebView 丢了键盘焦点时 Esc 仍然能退出。
//! 快捷键本身存在前端（`localStorage`），启动时由前端回填，和翻译一致。

use std::{
    sync::{atomic::{AtomicBool, AtomicU64, Ordering}, mpsc, Mutex, OnceLock},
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
const RECORDING_HOTKEY_ID: i32 = 0x5304;
const RECORDING_REBIND: u32 = WM_APP + 44;
const RECORDING_RELEASE_TIMER: usize = 0x5305;
static RECORDING_ACTIVE: Mutex<Option<ShortcutBinding>> = Mutex::new(None);
static RECORDING_PENDING: Mutex<Option<Pending>> = Mutex::new(None);
static RECORDING_RELEASE_GATE: Mutex<ReleaseGate> = Mutex::new(ReleaseGate(None));
const ESCAPE_ID: i32 = 0x5302;
const REBIND_MESSAGE: u32 = WM_APP + 40;
const ESCAPE_ON: u32 = WM_APP + 41;
const ESCAPE_OFF: u32 = WM_APP + 42;
const VK_ESCAPE: u32 = 0x1B;
const WINDOW_CLASS: &str = "Fly Island Screenshot Hotkey";
const HIDE_ANCHOR: u32 = WM_APP + 43;
const RELEASE_TIMER: usize = 0x5303;
static ANCHOR_SESSION: AtomicU64 = AtomicU64::new(0);
static RELEASE_GATE: Mutex<ReleaseGate> = Mutex::new(ReleaseGate(None));

// MOD_NOREPEAT handles normal captures. Recording a shortcut can introduce
// a held key that Windows did not observe under this registration.
struct ReleaseGate(Option<u32>);

impl ReleaseGate {
    fn prime(&mut self, key: Option<u32>, key_down: impl Fn(u32) -> bool) {
        self.0 = key.filter(|key| key_down(*key));
    }
    fn observe(&mut self, key_down: impl Fn(u32) -> bool) -> bool {
        self.0 = self.0.filter(|key| key_down(*key));
        self.0.is_some()
    }
}

pub(super) fn prepare_activation(hwnd: HWND, id: u64) {
    ANCHOR_SESSION.store(id, Ordering::Release);
    if let Err(error) = crate::win32::capture_activation::prepare(hwnd) {
        eprintln!("failed to prepare screenshot focus: {error}");
    }
}

pub(super) fn release_activation(id: u64) {
    if let Some(hwnd) = WINDOW.lock().ok().and_then(|value| *value) {
        let _ = message_window::post_message_with_wparam(HWND(hwnd as *mut _), HIDE_ANCHOR, id as usize);
    }
}

pub(super) fn is_activation_window(id: isize) -> bool {
    WINDOW.lock().ok().and_then(|value| *value) == Some(id)
}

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
    queue_binding(shortcut, &PENDING, REBIND_MESSAGE)
}

pub(crate) fn set_recording_shortcut(shortcut: String) -> Result<String, String> {
    queue_binding(shortcut, &RECORDING_PENDING, RECORDING_REBIND)
}

fn queue_binding(shortcut: String, slot: &Mutex<Option<Pending>>, message: u32) -> Result<String, String> {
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
        let mut pending = slot.lock().map_err(|error| error.to_string())?;
        if pending.is_some() {
            return Err("快捷键正在更新。".to_string());
        }
        *pending = Some((binding, sender));
    }
    if let Err(error) = message_window::post_message(HWND(hwnd as *mut _), message) {
        if let Ok(mut pending) = slot.lock() {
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
    let anchor = crate::win32::capture_activation::HotkeyAnchor::new(instance, WINDOW_CLASS)
        .map_err(|error| error.to_string())?;
    let hwnd = anchor.hwnd();
    if let Ok(mut window) = WINDOW.lock() {
        *window = Some(hwnd.0 as isize);
    }
    message_window::run_message_loop();
    let _ = hotkey::unregister(hwnd, HOTKEY_ID);
    let _ = hotkey::unregister(hwnd, ESCAPE_ID);
    let _ = hotkey::unregister(hwnd, RECORDING_HOTKEY_ID);
    Ok(())
}

fn apply_pending(hwnd: HWND, recording: bool) {
    let (slot, bindings, id, gate, timer) = if recording {
        (&RECORDING_PENDING, &RECORDING_ACTIVE, RECORDING_HOTKEY_ID, &RECORDING_RELEASE_GATE, RECORDING_RELEASE_TIMER)
    } else {
        (&PENDING, &ACTIVE, HOTKEY_ID, &RELEASE_GATE, RELEASE_TIMER)
    };
    let pending = slot.lock().ok().and_then(|mut value| value.take());
    let Some((binding, sender)) = pending else { return };
    let previous = bindings.lock().ok().and_then(|mut value| value.take());
    if binding.as_ref().map(|value| &value.label) == previous.as_ref().map(|value| &value.label) {
        let label = previous.as_ref().map(|value| value.label.clone()).unwrap_or_default();
        prime_release_gate(hwnd, gate, timer, previous.as_ref());
        if let Ok(mut active) = bindings.lock() { *active = previous; }
        let _ = sender.send(Ok(label));
        return;
    }
    if previous.is_some() {
        let _ = hotkey::unregister(hwnd, id);
    }
    let Some(binding) = binding else {
        prime_release_gate(hwnd, gate, timer, None);
        let _ = sender.send(Ok(String::new()));
        return;
    };
    let result = hotkey::register(hwnd, id, binding.modifiers, binding.key_code)
        .map(|()| binding.label.clone())
        .map_err(|error| format!("快捷键 {} 已被占用或无法注册：{error}", binding.label));
    let selected = if result.is_ok() {
        Some(binding)
    } else {
        previous.and_then(|old| hotkey::register(hwnd, id, old.modifiers, old.key_code).ok().map(|()| old))
    };
    prime_release_gate(hwnd, gate, timer, selected.as_ref());
    if let Ok(mut active) = bindings.lock() { *active = selected; }
    let _ = sender.send(result);
}

fn prime_release_gate(hwnd: HWND, gate: &Mutex<ReleaseGate>, timer: usize, binding: Option<&ShortcutBinding>) {
    if let Ok(mut gate) = gate.lock() {
        gate.prime(binding.map(|binding| binding.key_code), hotkey::key_down);
        hotkey::release_timer(hwnd, timer, gate.0.is_some());
    }
}

struct ScreenshotHotkeyWindow;

impl WindowMessages for ScreenshotHotkeyWindow {
    fn handle(hwnd: HWND, message: u32, wparam: WPARAM, _: LPARAM) -> Option<LRESULT> {
        if message == WM_HOTKEY && (wparam.0 == HOTKEY_ID as usize || wparam.0 == RECORDING_HOTKEY_ID as usize) {
            let recording = wparam.0 == RECORDING_HOTKEY_ID as usize;
            let gate = if recording { &RECORDING_RELEASE_GATE } else { &RELEASE_GATE };
            if gate.lock().is_ok_and(|gate| gate.0.is_some()) {
                return Some(LRESULT(0));
            }
            if recording && (!super::recording::enabled() || super::recording::stop_active()) {
                return Some(LRESULT(0));
            }
            if let Some(app) = APP.get() {
                if let Err(error) = crate::screenshot::window::show_from_hotkey(app, hwnd, recording) {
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
        } else if message == REBIND_MESSAGE || message == RECORDING_REBIND {
            apply_pending(hwnd, message == RECORDING_REBIND);
        } else if message == HIDE_ANCHOR {
            if ANCHOR_SESSION.compare_exchange(wparam.0 as u64, 0, Ordering::AcqRel, Ordering::Acquire).is_ok() {
                crate::win32::capture_activation::hide_anchor(hwnd);
            }
        } else if message == WM_TIMER && wparam.0 == RELEASE_TIMER
            && !RELEASE_GATE.lock().is_ok_and(|mut gate| gate.observe(hotkey::key_down))
        {
            hotkey::release_timer(hwnd, RELEASE_TIMER, false);
        } else if message == WM_TIMER && wparam.0 == RECORDING_RELEASE_TIMER
            && !RECORDING_RELEASE_GATE.lock().is_ok_and(|mut gate| gate.observe(hotkey::key_down))
        {
            hotkey::release_timer(hwnd, RECORDING_RELEASE_TIMER, false);
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::ReleaseGate;

    #[test]
    fn rebind_blocks_only_while_the_trigger_is_held() {
        let mut gate = ReleaseGate(None);
        gate.prime(Some(65), |key| key == 65);
        assert!(gate.observe(|key| key == 65));
        assert!(!gate.observe(|_| false));
        assert!(!gate.observe(|_| true), "a fresh press after release must pass");
        gate.prime(None, |_| true);
        assert!(!gate.observe(|_| true));
    }
}

#[cfg(test)]
#[path = "hotkey_tests.rs"]
mod desktop_tests;
