//! 豆包桌面端会话插件。
//!
//! 豆包是单窗口应用，窗口标题就是当前打开的会话名（`会话名 - 豆包`），所以不需要读数据库：
//! 枚举 `Doubao.exe` 的顶层窗口即可拿到"现在在看哪个对话"，点卡片把该窗口带到前台。

use fly_island_plugin_sdk::{json, run, session, Value};
use std::{
    collections::HashMap,
    path::Path,
    sync::{Mutex, PoisonError},
    time::Duration,
};
use windows::{
    core::{BOOL, PWSTR},
    Win32::{
        Foundation::{CloseHandle, HWND, LPARAM},
        System::Threading::{
            AttachThreadInput, GetCurrentThreadId, OpenProcess, QueryFullProcessImageNameW,
            PROCESS_NAME_FORMAT, PROCESS_QUERY_LIMITED_INFORMATION,
        },
        UI::WindowsAndMessaging::*,
    },
};

const PROCESS: &str = "Doubao.exe";
const SUFFIX_ZH: &str = " - 豆包";
const SUFFIX_EN: &str = " - Doubao";
/// 窗口在前台多久之内算"正在用"，超过就只是开着的旧会话。
const RUNNING_WINDOW_MS: i64 = 180_000;
const TITLE_LIMIT: usize = 200;

#[derive(Clone)]
struct Tracked {
    id: String,
    title: String,
    last_seen: i64,
    last_active: i64,
}

static TRACKED: Mutex<Vec<Tracked>> = Mutex::new(Vec::new());

fn main() {
    if std::env::args().any(|arg| arg == "--probe") {
        match poll(&Value::Null) {
            Ok(snapshot) => println!("{snapshot}"),
            Err(error) => eprintln!("doubao-sessions: {error}"),
        }
        return;
    }
    if let Err(error) = run(Duration::from_secs(5), poll, action) {
        eprintln!("doubao-sessions: {error}");
        std::process::exit(1);
    }
}

/// `会话名 - 豆包` / `会话名 - Doubao` 去掉后缀；不是豆包的会话窗口就返回 None。
fn conversation_title(window_title: &str) -> Option<String> {
    let raw = window_title.trim();
    let body = raw
        .strip_suffix(SUFFIX_ZH)
        .or_else(|| raw.strip_suffix(SUFFIX_EN))?
        .trim();
    if body.is_empty() {
        return None;
    }
    Some(body.chars().take(TITLE_LIMIT).collect())
}

/// 会话 id 只用来区分卡片，标题不变它就稳定；FNV-1a 不依赖随机种子。
fn session_id(title: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in title.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x100_0000_01b3);
    }
    format!("ds-{hash:016x}")
}

/// 宿主回传的动作 id 可能带插件命名空间（`doubao-sessions/focus:ds-…`），统一剥掉。
fn action_session_id(action: &str) -> &str {
    let after_namespace = action.rsplit('/').next().unwrap_or(action);
    after_namespace
        .rsplit_once("focus:")
        .map_or(after_namespace, |(_, id)| id)
        .trim()
}

unsafe fn window_title(hwnd: HWND) -> String {
    let length = GetWindowTextLengthW(hwnd);
    if length <= 0 {
        return String::new();
    }
    let mut buffer = vec![0u16; length as usize + 1];
    let written = GetWindowTextW(hwnd, &mut buffer);
    if written <= 0 {
        return String::new();
    }
    String::from_utf16_lossy(&buffer[..written as usize])
}

unsafe fn process_exe(pid: u32) -> Option<String> {
    let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
    let mut buffer = [0u16; 1024];
    let mut size = buffer.len() as u32;
    let result = QueryFullProcessImageNameW(
        process,
        PROCESS_NAME_FORMAT(0),
        PWSTR(buffer.as_mut_ptr()),
        &mut size,
    );
    let _ = CloseHandle(process);
    if result.is_err() || size == 0 {
        return None;
    }
    let full = String::from_utf16_lossy(&buffer[..size as usize]);
    Path::new(&full)
        .file_name()
        .and_then(|name| name.to_str())
        .map(str::to_owned)
}

struct Search {
    found: Vec<(isize, String)>,
}

/// 所有打开了会话的豆包顶层窗口，附带标题里那个会话名。
fn scan() -> Vec<(isize, String)> {
    unsafe extern "system" fn visit(hwnd: HWND, lparam: LPARAM) -> BOOL {
        // SAFETY: EnumWindows 同步回调，lparam 指向存活到调用结束的 Search。
        let search = unsafe { &mut *(lparam.0 as *mut Search) };
        let title = unsafe { window_title(hwnd) };
        if let Some(conversation) = conversation_title(&title) {
            if unsafe { IsWindowVisible(hwnd).as_bool() } {
                let mut pid = 0u32;
                unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
                let exe = unsafe { process_exe(pid) };
                if exe.is_some_and(|name| name.eq_ignore_ascii_case(PROCESS)) {
                    search.found.push((hwnd.0 as isize, conversation));
                }
            }
        }
        true.into()
    }
    let mut search = Search { found: Vec::new() };
    // SAFETY: visit 只在本调用期间被枚举器调用，Search 活到 EnumWindows 返回。
    let _ = unsafe { EnumWindows(Some(visit), LPARAM((&mut search as *mut Search) as isize)) };
    search.found
}

fn poll(_settings: &Value) -> Result<Value, String> {
    let windows = scan();
    let now = fly_island_plugin_sdk::now();
    let foreground = unsafe { GetForegroundWindow() };
    let mut tracked = TRACKED.lock().unwrap_or_else(PoisonError::into_inner);

    let mut seen: HashMap<String, (isize, i64)> = HashMap::new();
    for (hwnd, title) in &windows {
        let active = foreground.0 as isize == *hwnd;
        seen.insert(title.clone(), (*hwnd, if active { now } else { 0 }));
    }

    // 豆包改名很常见（标题随对话内容变），本次没看到的会话直接丢掉，否则会留下幽灵卡片。
    tracked.retain(|entry| seen.contains_key(&entry.title));
    for (title, (_, active_at)) in &seen {
        match tracked.iter_mut().find(|entry| &entry.title == title) {
            Some(entry) => {
                entry.last_seen = now;
                if *active_at > 0 {
                    entry.last_active = *active_at;
                }
            }
            None => tracked.push(Tracked {
                id: session_id(title),
                title: title.clone(),
                last_seen: now,
                last_active: if *active_at > 0 { *active_at } else { now },
            }),
        }
    }

    let sessions: Vec<Value> = tracked
        .iter()
        .map(|entry| {
            let status = if now - entry.last_active < RUNNING_WINDOW_MS {
                "running"
            } else {
                "completed"
            };
            session(
                &entry.id,
                &entry.title,
                None,
                status,
                entry.last_active,
                Some(&format!("focus:{}", entry.id)),
            )
        })
        .collect();

    Ok(json!({"quota": [], "sessions": sessions, "notifications": []}))
}

/// Windows 只让前台窗口把前台交出去，借前台线程的输入队列再还回去。
unsafe fn focus_window(hwnd: HWND) {
    if unsafe { IsIconic(hwnd).as_bool() } {
        let _ = unsafe { ShowWindowAsync(hwnd, SW_RESTORE) };
    } else if !unsafe { IsWindowVisible(hwnd).as_bool() } {
        let _ = unsafe { ShowWindowAsync(hwnd, SW_SHOW) };
    }
    let foreground = unsafe { GetForegroundWindow() };
    let current = unsafe { GetCurrentThreadId() };
    let other = if foreground.0.is_null() {
        0
    } else {
        unsafe { GetWindowThreadProcessId(foreground, None) }
    };
    let attached = other != 0
        && other != current
        && unsafe { AttachThreadInput(other, current, true).as_bool() };
    let _ = unsafe { BringWindowToTop(hwnd) };
    let _ = unsafe {
        SetWindowPos(
            hwnd,
            Some(HWND_TOPMOST),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
        )
    };
    let _ = unsafe {
        SetWindowPos(
            hwnd,
            Some(HWND_NOTOPMOST),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
        )
    };
    let _ = unsafe { SetForegroundWindow(hwnd) };
    if attached {
        let _ = unsafe { AttachThreadInput(other, current, false) };
    }
}

fn action(action_id: &str, _settings: &Value) -> Result<Value, String> {
    let wanted = action_session_id(action_id);
    let title = {
        let tracked = TRACKED.lock().unwrap_or_else(PoisonError::into_inner);
        tracked
            .iter()
            .find(|entry| entry.id == wanted)
            .map(|entry| entry.title.clone())
            .ok_or_else(|| "未知会话".to_owned())?
    };
    let lower = title.to_lowercase();
    let target = scan().into_iter().find(|(_, conversation)| {
        conversation.to_lowercase().starts_with(&lower)
    });
    let (hwnd, _) = target.ok_or_else(|| "豆包窗口已关闭".to_owned())?;
    unsafe { focus_window(HWND(hwnd as *mut _)) };
    Ok(json!(true))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn titles_lose_the_app_suffix_in_both_languages() {
        assert_eq!(conversation_title("下载GitHub仓库 - 豆包").as_deref(), Some("下载GitHub仓库"));
        assert_eq!(conversation_title("Fix the build - Doubao").as_deref(), Some("Fix the build"));
        assert_eq!(conversation_title("豆包"), None);
        assert_eq!(conversation_title(" - 豆包"), None);
        assert_eq!(conversation_title("什么都没开"), None);
    }

    #[test]
    fn ids_follow_the_title_and_survive_a_restart() {
        assert_eq!(session_id("下载GitHub仓库"), session_id("下载GitHub仓库"));
        assert_ne!(session_id("下载GitHub仓库"), session_id("别的对话"));
        assert_eq!(session_id(""), "ds-cbf29ce484222325");
        assert!(session_id("下载GitHub仓库").starts_with("ds-"));
    }

    #[test]
    fn actions_may_arrive_namespaced() {
        assert_eq!(action_session_id("focus:ds-abc"), "ds-abc");
        assert_eq!(action_session_id("doubao-sessions/focus:ds-abc"), "ds-abc");
        assert_eq!(action_session_id("ds-abc"), "ds-abc");
    }

    #[test]
    fn an_unknown_action_target_is_an_error_not_a_guess() {
        TRACKED.lock().unwrap_or_else(PoisonError::into_inner).clear();
        assert!(action("focus:ds-missing", &Value::Null).is_err());
    }
}