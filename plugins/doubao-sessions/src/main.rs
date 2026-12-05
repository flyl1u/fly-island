//! 豆包桌面端会话插件。
//!
//! 豆包是单窗口应用，窗口标题就是当前打开的会话名（`会话名 - 豆包`），所以不需要读数据库：
//! 枚举 `Doubao.exe` 的顶层窗口即可拿到"现在在看哪个对话"，点卡片把该窗口带到前台；
//! 豆包已经关掉时，按记下来的可执行文件路径把它重新拉起来。

use fly_island_plugin_sdk::{json, run, session, Value};
use std::{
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
/// 窗口消失后卡片默认留 5 分钟；用户可以在插件设置里改（`keep`，单位分钟，0 表示立刻消失）。
const KEEP_DEFAULT_MINUTES: i64 = 5;
const KEEP_MAX_MINUTES: i64 = 24 * 60;
/// 关掉豆包后点卡片会重新拉起，最多等这么久让窗口出现。
const LAUNCH_WAIT: Duration = Duration::from_secs(8);
const LAUNCH_POLL: Duration = Duration::from_millis(250);
const TITLE_LIMIT: usize = 200;

#[derive(Clone)]
struct Tracked {
    /// 卡片身份：绑定窗口，不随标题变；豆包按对话内容改名时卡片不会跳。
    id: String,
    hwnd: isize,
    title: String,
    /// 进程完整路径，豆包被关掉后用它重新拉起。
    exe: String,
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
fn session_id(title: &str, hwnd: isize) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in title.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x100_0000_01b3);
    }
    for byte in (hwnd as u64).to_le_bytes() {
        hash ^= u64::from(byte);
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
    let name = Path::new(&full).file_name()?.to_str()?;
    name.eq_ignore_ascii_case(PROCESS).then_some(full)
}

struct Seen {
    hwnd: isize,
    title: String,
    exe: String,
}

struct Search {
    found: Vec<Seen>,
}

/// 所有打开了会话的豆包顶层窗口，附带标题里那个会话名和进程路径。
fn scan() -> Vec<Seen> {
    unsafe extern "system" fn visit(hwnd: HWND, lparam: LPARAM) -> BOOL {
        // SAFETY: EnumWindows 同步回调，lparam 指向存活到调用结束的 Search。
        let search = unsafe { &mut *(lparam.0 as *mut Search) };
        let title = unsafe { window_title(hwnd) };
        if let Some(conversation) = conversation_title(&title) {
            if unsafe { IsWindowVisible(hwnd).as_bool() } {
                let mut pid = 0u32;
                unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
                if let Some(exe) = unsafe { process_exe(pid) } {
                    search.found.push(Seen { hwnd: hwnd.0 as isize, title: conversation, exe });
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

/// 设置里的 `enabled` 是插件自己的总开关（宿主对本地插件不给开关）；缺省按开启处理。
fn enabled(settings: &Value) -> bool {
    settings["enabled"].as_bool().unwrap_or(true)
}

/// 设置里的 `keep` 是分钟数；缺省或非法值退回 5 分钟，超范围夹到 0~24 小时。
fn keep_minutes(settings: &Value) -> i64 {
    settings["keep"]
        .as_str()
        .and_then(|value| value.trim().parse::<i64>().ok())
        .unwrap_or(KEEP_DEFAULT_MINUTES)
        .clamp(0, KEEP_MAX_MINUTES)
}

/// 卡片右下角那个时间：开着的时候每次刷新都算"刚刚"，关掉之后才冻结在关闭时刻。
fn updated_at(alive: bool, now: i64, last_active: i64) -> i64 {
    if alive {
        now
    } else {
        last_active
    }
}

/// 一条记录该不该留在列表里：窗口还开着就留，关掉了才按 `keep` 倒计时。
fn should_keep(alive: bool, age_ms: i64, keep_ms: i64) -> bool {
    alive || age_ms < keep_ms
}

fn poll(settings: &Value) -> Result<Value, String> {
    // 总开关关掉就当插件不存在：清空已跟踪的窗口，连空快照一起发出去，让岛上的卡片立刻消失。
    if !enabled(settings) {
        TRACKED.lock().unwrap_or_else(PoisonError::into_inner).clear();
        return Ok(json!({"quota": [], "sessions": [], "notifications": []}));
    }

    let windows = scan();
    let now = fly_island_plugin_sdk::now();
    let foreground = unsafe { GetForegroundWindow() }.0 as isize;
    let live: Vec<isize> = windows.iter().map(|window| window.hwnd).collect();
    let mut tracked = TRACKED.lock().unwrap_or_else(PoisonError::into_inner);

    for window in &windows {
        match tracked.iter_mut().find(|entry| entry.hwnd == window.hwnd) {
            // 豆包会跟着对话内容改标题：同一个窗口只换标题，卡片身份保持不变。
            Some(entry) => {
                entry.title = window.title.clone();
                entry.exe = window.exe.clone();
                entry.last_seen = now;
                if window.hwnd == foreground {
                    entry.last_active = now;
                }
            }
            // 豆包被关掉又重开：窗口句柄变了、标题还是那个会话。认领旧条目而不是新建一条，
            // 否则同一个对话会在列表里留一张"已结束"的幽灵卡片。
            None => match tracked.iter_mut().find(|entry| {
                !live.contains(&entry.hwnd)
                    && entry.title == window.title
                    && entry.exe.eq_ignore_ascii_case(&window.exe)
            }) {
                Some(entry) => {
                    entry.hwnd = window.hwnd;
                    entry.last_seen = now;
                    entry.last_active = now;
                }
                None => tracked.push(Tracked {
                    id: session_id(&window.title, window.hwnd),
                    hwnd: window.hwnd,
                    title: window.title.clone(),
                    exe: window.exe.clone(),
                    last_seen: now,
                    last_active: now,
                }),
            },
        }
    }

    // 窗口还开着的条目永远留着；已经关掉的按设置的时间过期。keep 设成 0 只是"关掉就消失"，
    // 不能把正在用的卡片也一起清掉。
    let keep_ms = keep_minutes(settings) * 60_000;
    tracked.retain(|entry| should_keep(live.contains(&entry.hwnd), now - entry.last_seen, keep_ms));

    let mut sessions: Vec<Value> = Vec::new();
    for entry in tracked.iter() {
        // 豆包是单窗口应用，窗口还在就等于这个会话还开着；只有窗口没了才算结束。
        let alive = live.contains(&entry.hwnd);
        let status = if alive { "running" } else { "completed" };
        sessions.push(session(
            &entry.id,
            &entry.title,
            None,
            status,
            updated_at(alive, now, entry.last_active),
            Some(&format!("focus:{}", entry.id)),
        ));
    }
    sessions.sort_by_key(|item| std::cmp::Reverse(item["updatedAt"].as_i64().unwrap_or(0)));
    sessions.dedup_by(|a, b| a["id"] == b["id"]);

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
    let attached =
        other != 0 && other != current && unsafe { AttachThreadInput(other, current, true).as_bool() };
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

/// 点卡片：窗口还在就带到前台，被关掉了就把它重新拉起来再带到前台。
fn action(action_id: &str, settings: &Value) -> Result<Value, String> {
    if !enabled(settings) {
        return Err("插件已在设置里关闭".into());
    }
    let wanted = action_session_id(action_id);
    let target = {
        let tracked = TRACKED.lock().unwrap_or_else(PoisonError::into_inner);
        tracked
            .iter()
            .find(|entry| entry.id == wanted)
            .map(|entry| (entry.hwnd, entry.exe.clone()))
            .ok_or_else(|| format!("未知会话：{wanted}"))?
    };

    if unsafe { IsWindow(Some(HWND(target.0 as *mut _))).as_bool() } {
        if let Some(seen) = scan().into_iter().find(|window| window.hwnd == target.0) {
            unsafe { focus_window(HWND(seen.hwnd as *mut _)) };
            eprintln!("doubao-sessions: focused {}", seen.title);
            return Ok(json!(true));
        }
    }

    // 记录的那个窗口没了，但豆包可能已经被重新打开（新窗口、新 id）：先认领现成的。
    if let Some(window) = scan().into_iter().find(|window| window.exe == target.1) {
        unsafe { focus_window(HWND(window.hwnd as *mut _)) };
        eprintln!("doubao-sessions: focused reopened window {}", window.title);
        return Ok(json!(true));
    }

    // 豆包已经被关掉：按记录的路径重新启动，等窗口出现再带到前台。
    std::process::Command::new(&target.1)
        .spawn()
        .map_err(|error| format!("启动豆包失败：{error}"))?;
    let deadline = std::time::Instant::now() + LAUNCH_WAIT;
    while std::time::Instant::now() < deadline {
        std::thread::sleep(LAUNCH_POLL);
        let found = scan().into_iter().find(|window| window.exe == target.1);
        if let Some(window) = found {
            unsafe { focus_window(HWND(window.hwnd as *mut _)) };
            eprintln!("doubao-sessions: launched and focused {}", window.title);
            return Ok(json!(true));
        }
    }
    eprintln!("doubao-sessions: launched but no window appeared");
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
        assert_eq!(session_id("下载GitHub仓库", 1), session_id("下载GitHub仓库", 1));
        assert_ne!(session_id("下载GitHub仓库", 1), session_id("别的对话", 1));
        assert_ne!(session_id("下载GitHub仓库", 1), session_id("下载GitHub仓库", 2));
        assert!(session_id("下载GitHub仓库", 1).starts_with("ds-"));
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

    #[test]
    fn the_master_switch_defaults_to_on() {
        assert!(enabled(&Value::Null));
        assert!(enabled(&json!({"enabled": true})));
        assert!(!enabled(&json!({"enabled": false})));
        assert!(enabled(&json!({"enabled": "yes"})));
    }

    #[test]
    fn a_disabled_plugin_publishes_nothing_and_drops_its_cards() {
        let now = fly_island_plugin_sdk::now();
        {
            let mut tracked = TRACKED.lock().unwrap_or_else(PoisonError::into_inner);
            tracked.clear();
            tracked.push(Tracked {
                id: "ds-kept".into(),
                hwnd: 1,
                title: "关掉开关前的对话".into(),
                exe: "Doubao.exe".into(),
                last_seen: now,
                last_active: now,
            });
        }
        let snapshot = poll(&json!({"enabled": false})).unwrap();
        assert_eq!(snapshot["sessions"].as_array().map(Vec::len), Some(0));
        // 测试并行跑，别的用例也会往 TRACKED 里塞条目，这里只认自己那条有没有被清掉。
        let kept = TRACKED
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .iter()
            .any(|entry| entry.id == "ds-kept");
        assert!(!kept);
        assert!(action("focus:ds-kept", &json!({"enabled": false})).is_err());
    }

    #[test]
    fn a_running_card_keeps_its_timestamp_fresh() {
        assert_eq!(updated_at(true, 1_000, 200), 1_000);
        assert_eq!(updated_at(false, 1_000, 200), 200);
    }

    #[test]
    fn keep_zero_still_keeps_the_open_window() {
        // 设成"立即消失"只针对已经关掉的窗口，正在用的卡片不能被顺手清掉。
        assert!(should_keep(true, 0, 0));
        assert!(should_keep(true, 999_999, 0));
        assert!(!should_keep(false, 0, 0));
        assert!(should_keep(false, 1_000, 5 * 60_000));
        assert!(!should_keep(false, 5 * 60_000, 5 * 60_000));
    }

    #[test]
    fn keep_follows_the_plugin_setting() {
        assert_eq!(keep_minutes(&Value::Null), KEEP_DEFAULT_MINUTES);
        assert_eq!(keep_minutes(&json!({"keep": "2"})), 2);
        assert_eq!(keep_minutes(&json!({"keep": "60"})), 60);
        assert_eq!(keep_minutes(&json!({"keep": "0"})), 0);
        assert_eq!(keep_minutes(&json!({"keep": "abc"})), KEEP_DEFAULT_MINUTES);
        assert_eq!(keep_minutes(&json!({"keep": "99999"})), KEEP_MAX_MINUTES);
        assert_eq!(keep_minutes(&json!({"keep": "-5"})), 0);
    }

    #[test]
    fn a_closed_window_keeps_its_card_for_a_while() {
        // 窗口已经重建，所以这里直接检查保留策略的边界：刚消失的留着，超时的丢掉。
        let now = fly_island_plugin_sdk::now();
        let keep_ms = keep_minutes(&json!({"keep": "5"})) * 60_000;
        let mut tracked = TRACKED.lock().unwrap_or_else(PoisonError::into_inner);
        tracked.clear();
        tracked.push(Tracked {
            id: "ds-recent".into(),
            hwnd: 1,
            title: "刚关掉的对话".into(),
            exe: "Doubao.exe".into(),
            last_seen: now - 1_000,
            last_active: now - 1_000,
        });
        tracked.push(Tracked {
            id: "ds-stale".into(),
            hwnd: 2,
            title: "六分钟前关掉的对话".into(),
            exe: "Doubao.exe".into(),
            last_seen: now - keep_ms - 1_000,
            last_active: now - keep_ms - 1_000,
        });
        tracked.retain(|entry| now - entry.last_seen < keep_ms);
        let stale_gone = tracked.iter().all(|entry| entry.id != "ds-stale");
        let recent_kept = tracked.iter().any(|entry| entry.id == "ds-recent");
        assert!(stale_gone, "超时的条目应该被清掉");
        assert!(recent_kept, "刚关掉的条目应该留着");
    }
}