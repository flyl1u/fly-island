//! 豆包桌面端会话插件。
//!
//! 豆包是单窗口应用，窗口标题就是当前打开的会话名（`会话名 - 豆包`），所以不需要读数据库：
//! 枚举 `Doubao.exe` 的顶层窗口即可拿到"现在在看哪个对话"，点卡片把该窗口带到前台；
//! 豆包已经关掉时，按记下来的可执行文件路径把它重新拉起来。
//!
//! 卡片只有一张，身份是固定的 `SESSION_ID`；标题和句柄都只是展示/运行期数据。豆包换对话会改
//! 标题、重启会换句柄，卡片都还是同一张，所以不需要"按标题认领"这种猜测，也就不会分裂出幽灵卡。
//!
//! 权限与窗口行为：
//! - "窗口还在"和"窗口可见"是两件事，这里只认前者：`EnumWindows` 本来就枚举最小化、被
//!   `SW_HIDE` 收进托盘的顶层窗口，所以识别不看 `IsWindowVisible`，只有聚焦时才按需要
//!   `SW_RESTORE` / `SW_SHOW` 把窗口放出来。最小化不会让卡片消失。
//! - 豆包以管理员权限或受保护进程形态运行时，普通权限的插件用
//!   `PROCESS_QUERY_LIMITED_INFORMATION` 读路径通常仍然可以；万一失败，就用 Toolhelp
//!   快照按 pid 查映像名（不需要打开进程）确认"这是不是豆包"，确认是就照常算开着，
//!   只是没有完整路径、暂时不能自动拉起。两条都确认不了就跳过这个窗口：宁可少一张卡，
//!   也不能把别的应用（标题同样以 ` - 豆包` 结尾的浏览器标签页之类）的标题当会话发布。
//! - 把窗口带到前台不涉及跨进程发消息，不需要额外权限，但仍受系统的前台锁定规则约束：用户正在
//!   别的窗口里输入时，这次聚焦可能被系统拒绝，卡片只是不会跳过去。
//! - 重新拉起豆包前不只查"文件在不在、是不是叫 Doubao.exe"：那挡不住有人把同名程序放到这个路径。
//!   插件会验一次 Authenticode 签名（`WinVerifyTrust`，只查本机缓存的证书链、不查吊销、不联网），
//!   再核对通过校验的签名证书指纹。新证书需要更新受信名单，否则提示手动打开。
//! - 拉起时走 `Application\Doubao.exe` 这个启动器，而不是窗口进程所在的 `Application\app\Doubao.exe`：
//!   后者必须由启动器带上 `--start_time` 并以 Application 为工作目录才正常，直接开会得到一张空标题的
//!   窗口，页面加载不出来。
//! - 拉起之后不抢窗口：先等可见且够大的主窗口自己出现，再等它画完第一帧，才做一次温和聚焦
//!   （已经是前台就什么都不做）。对还在初始化的 Chromium 窗口强行改可见性/置顶，会让它停在
//!   第一帧上不再重绘，表现就是"窗口在、键盘能打、界面不动"。
//! - 窗口被关到托盘（进程还在、窗口被 `SW_HIDE` 藏起来）时不替它 `ShowWindow`：豆包内部仍然认为
//!   自己没显示，那样显示出来的窗口会停在上一帧。这时改为再调一次启动器，让豆包自己把窗口 show
//!   出来——和双击桌面图标同一套动作。
//! - 卡片上的时间戳报的是"这个对话上一次真的变化"（换了对话、豆包重新起来），不是"上一次轮询"。
//!   宿主把归档点记成这个值，之后只要它变大就当这个会话又开了一轮、把卡片放回列表；每轮刷新都
//!   报当前时间的话，用户归档的卡片会在 5 秒后自己滑回来。
//!
//! 状态为什么不是"窗口开着就算 running"：
//!
//! 宿主拿 `running` 做两件事——岛屿贴着不收回、以及"完成"那一声的起点。所以恒报 running 时，
//! 岛屿会一直贴着不走，一条完成提醒也发不出来；反过来把"一轮写完了"报早了，用户就会多听一声
//! 假的完成提示。判准只能靠界面：见 [`uia`]，用停止键、文字增长、静默时长三个信号合起来判。
//!
//! 省电：界面树只有豆包在前台时才扫（每次约 33ms）。不在前台时唯一的例外是"还在写"——这时候
//! 必须能让状态自己走完，否则人切去干别的，岛屿就一直贴着不回。后台降到十几秒看一次，够判断。

use fly_island_plugin_sdk::{json, run, session, Value};
use std::{
    collections::HashMap,
    mem::size_of,
    path::{Path, PathBuf},
    sync::PoisonError,
    time::Duration,
};
use window::{best_window, focus_window, reveal_window, shown_window, window_frame, Frame};
use windows::{
    core::{BOOL, PWSTR},
    Win32::{
        Foundation::{CloseHandle, HWND, LPARAM},
        System::{
            Diagnostics::ToolHelp::{
                CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
                TH32CS_SNAPPROCESS,
            },
            Threading::{
                OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_FORMAT,
                PROCESS_QUERY_LIMITED_INFORMATION,
            },
        },
        UI::WindowsAndMessaging::*,
    },
};

mod launcher;
mod uia;
mod judge;
mod window;
pub(crate) use judge::{
    finished_body, heartbeat, kept_notified, record_trace, scan_due, status_of, watch, Tracked,
    BACKGROUND_SCAN_MS, SESSION_ID, TRACKED,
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
/// 拉起后看到窗口先不动它，等这么久让它把第一帧画完再谈聚焦。宿主给动作的上限是 15 秒，
/// 这里加起来最多 9.5 秒，留得下余量。
const SETTLE_LAUNCH: Duration = Duration::from_millis(1500);
/// 唤醒托盘里的豆包时它早就初始化好了，只需很短的一段，免得点一下要干等。
const SETTLE_WAKE: Duration = Duration::from_millis(400);
/// 算"已经正常显示出来"的最小窗口边长。豆包启动初期会先冒出几十像素的辅助窗口
/// （实测有个 52×52 的置顶窗），那个不能当成主窗口去动。
const MIN_WINDOW: i32 = 200;
const TITLE_LIMIT: usize = 200;


fn main() {
    if std::env::args().any(|arg| arg == "--probe") {
        match poll(&Value::Null) {
            Ok(snapshot) => println!("{snapshot}"),
            Err(error) => eprintln!("doubao-sessions: {error}"),
        }
        return;
    }
    // 排查用：把界面树里"可能表示在忙"的控件逐帧倒出来，找真正的生成中标记。
    // 平时没有任何调用路径会走到这里。
    if std::env::args().any(|arg| arg == "--dump-tree") {
        uia::dump(
            || best_window(&scan(), 0).map(|window| window.hwnd),
            Duration::from_secs(2),
        );
        return;
    }
    if let Err(error) = run(Duration::from_secs(3), poll, action) {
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

/// 宿主回传的动作 id 可能带插件命名空间（`doubao-sessions/focus:doubao`），统一剥掉。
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

/// `PROCESS_QUERY_LIMITED_INFORMATION` 就是给"跨权限级别看一眼"用的：普通权限的插件读
/// 管理员权限运行的豆包也能拿到路径，不需要提权。受保护进程、进程正在退出这类情况下会失败，
/// 这时交给 [`process_images`] 的映像名兜底，不要据此认为窗口没了。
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
    Some(full)
}

/// 所有进程的映像名（pid → 名字），一次扫描只拍一张快照。快照不打开目标进程，所以管理员
/// 权限、受保护的豆包也查得到名字。仅在读取候选窗口的进程路径失败时创建快照。
fn process_images() -> HashMap<u32, String> {
    let mut images = HashMap::new();
    let snapshot = match unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) } {
        Ok(snapshot) => snapshot,
        Err(_) => return images,
    };
    let mut entry = PROCESSENTRY32W {
        dwSize: size_of::<PROCESSENTRY32W>() as u32,
        ..Default::default()
    };
    let mut more = unsafe { Process32FirstW(snapshot, &mut entry) }.is_ok();
    while more {
        let name = String::from_utf16_lossy(&entry.szExeFile);
        let name = name.trim_end_matches('\0');
        if !name.is_empty() {
            images.insert(entry.th32ProcessID, name.to_string());
        }
        more = unsafe { Process32NextW(snapshot, &mut entry) }.is_ok();
    }
    let _ = unsafe { CloseHandle(snapshot) };
    images
}

/// 判定窗口背后是不是豆包：完整路径优先，其次进程映像名。两条都拿不到就放弃这个窗口 ——
/// 宁可少一张卡，也不能把别的应用的标题当成豆包会话发出去（浏览器标签页同样可能以
/// ` - 豆包` 结尾）。
fn owner_verdict(path: Option<String>, image: Option<String>) -> Option<String> {
    if let Some(path) = path {
        return Path::new(&path)
            .file_name()
            .is_some_and(|name| name.eq_ignore_ascii_case(PROCESS))
            .then_some(path);
    }
    match image {
        // 名字对得上：窗口确实还在，只是拿不到完整路径，暂时不能自动拉起。
        Some(name) if name.eq_ignore_ascii_case(PROCESS) => Some(String::new()),
        _ => None,
    }
}

/// 这个窗口背后是不是豆包。返回 `Some(路径)` / `Some("")`（是豆包、路径未知），
/// 确认不了或者确认是别的程序都返回 `None`。
fn doubao_owner(pid: u32, images: &mut Option<HashMap<u32, String>>) -> Option<String> {
    // SAFETY: pid came from the window owner query; process_exe owns its temporary handle.
    let path = unsafe { process_exe(pid) };
    let fallback = if path.is_none() {
        images.get_or_insert_with(process_images).get(&pid).cloned()
    } else {
        None
    };
    owner_verdict(path, fallback)
}

#[derive(Clone)]
struct Seen {
    hwnd: isize,
    title: String,
    exe: String,
    frame: Frame,
}

struct Search {
    found: Vec<Seen>,
    images: Option<HashMap<u32, String>>,
}

/// 所有打开了会话的豆包顶层窗口，附带标题里那个会话名和进程路径。
///
/// 这里刻意不看 `IsWindowVisible`：最小化、甚至被 `SW_HIDE` 收进托盘的窗口都还"在"，
/// 枚举得到、标题也读得到，卡片就该继续亮着。可见性只影响聚焦时要不要把窗口放出来。
fn scan() -> Vec<Seen> {
    unsafe extern "system" fn visit(hwnd: HWND, lparam: LPARAM) -> BOOL {
        // SAFETY: EnumWindows 同步回调，lparam 指向存活到调用结束的 Search。
        let search = unsafe { &mut *(lparam.0 as *mut Search) };
        let title = unsafe { window_title(hwnd) };
        if let Some(conversation) = conversation_title(&title) {
            let mut pid = 0u32;
            unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
            if let Some(exe) = doubao_owner(pid, &mut search.images) {
                search.found.push(Seen {
                    hwnd: hwnd.0 as isize,
                    title: conversation,
                    exe,
                    frame: unsafe { window_frame(hwnd) },
                });
            }
        }
        true.into()
    }
    let mut search = Search {
        found: Vec::new(),
        images: None,
    };
    // SAFETY: visit 只在本调用期间被枚举器调用，Search 活到 EnumWindows 返回。
    let _ = unsafe { EnumWindows(Some(visit), LPARAM((&mut search as *mut Search) as isize)) };
    search.found
}

/// 设置里的 `enabled` 是插件自己的总开关（宿主对本地插件不给开关）；缺省按开启处理。
fn enabled(settings: &Value) -> bool {
    settings["enabled"].as_bool().unwrap_or(true)
}

/// 写完要在岛上提醒一次。
fn notify_enabled(settings: &Value) -> bool {
    settings["notify"].as_bool().unwrap_or(true)
}

fn keep_minutes(settings: &Value) -> i64 {
    settings["keep"]
        .as_str()
        .and_then(|value| value.trim().parse::<i64>().ok())
        .unwrap_or(KEEP_DEFAULT_MINUTES)
        .clamp(0, KEEP_MAX_MINUTES)
}

/// 一条记录该不该留在列表里：窗口还开着就留，关掉了才按 `keep` 倒计时。
fn should_keep(alive: bool, age_ms: i64, keep_ms: i64) -> bool {
    alive || age_ms < keep_ms
}

/// 把这次扫描到的窗口并进跟踪表。身份只看 `SESSION_ID`，所以这里没有任何"按标题认领"的猜测：
/// 窗口没了就把句柄置空（卡片转成已结束），窗口回来还是同一张卡。
///
/// 跟踪表就是"卡片数据"本身（一张卡一条），关掉插件开关时只停发布、不动它，重新打开还能接上。
///
/// 时间戳只在这个会话真的变了的时候才动（见 [`Tracked::changed`]）：最小化、恢复、切前台
/// 都是"还是这个对话"，不动它，否则宿主刚归档的卡片会被下一轮刷新顶回来。
/// 测试里只关心窗口怎么接上，用时不参与判定，所以给一个不带设置参数的入口。
#[cfg(test)]
fn sync(tracked: &mut Vec<Tracked>, windows: &[Seen], foreground: isize, now: i64) {
    sync_with(tracked, windows, foreground, now)
}

fn sync_with(
    tracked: &mut Vec<Tracked>,
    windows: &[Seen],
    foreground: isize,
    now: i64,
) {
    let Some(window) = best_window(windows, foreground) else {
        // 一个豆包窗口都没有了（进程真的退出）：别让卡片继续指着已经销毁的句柄，转成"已结束"。
        // 注意能走到这里只代表"窗口不存在"，最小化 / 收进托盘不算。
        //
        // 这里刻意不推进 `changed`：关掉豆包不该把已经被归档的卡片顶回来，卡片什么时候消失
        // 由 `keep` 倒计时（读 `last_seen`）决定，和归档互不干扰。
        for entry in tracked.iter_mut() {
            entry.hwnd = None;
            // 窗口没了就是这一轮结束了；把界面观测一起清掉，避免下次拉起来时
            // 拿着上一轮的签名去比，白亮一次灯。
            entry.generating = Some(false);
            entry.signature = None;
            entry.busy = None;
            entry.scanned_at = 0;
            entry.was_foreground = false;
            entry.stop_at = 0;
            entry.gone_at = 0;
            entry.reported = None;
            // 这一轮的东西一样都不留：起点、是不是写过字、等确认、完成时刻。
            // 留着的话，2 分钟内插件重启会把一个早就结束的回合接回来，再报一声"写完了"。
            forget_round_of(entry);
        }
        return;
    };

    match tracked.iter_mut().find(|entry| entry.id == SESSION_ID) {
        // 换对话改标题、重启换句柄：同一个应用还是同一张卡，只更新展示数据和句柄。
        Some(entry) => {
            let retitled = entry.title != window.title;
            let reappeared = entry.hwnd != Some(window.hwnd);
            entry.hwnd = Some(window.hwnd);
            entry.title = window.title.clone();
            // 这次读不到路径（受保护进程之类）时别把上次记下的路径冲掉，否则窗口关掉后就
            // 没法自动拉起了。
            if !window.exe.is_empty() {
                entry.exe = window.exe.clone();
            }
            if retitled || reappeared {
                entry.changed = now;
            }
            if retitled || reappeared {
                // 换了对话 / 窗口重新出现，上一轮的字数、静默时间、在前台与否全都不作数了。
                // 不重置的话，新对话开头的字数增长会被当成"接着上一轮还在写"。
                entry.generating = None;
                entry.signature = None;
                entry.busy = None;
                entry.active_at = now;
                entry.scanned_at = 0;
                entry.was_foreground = false;
                entry.stop_at = 0;
                entry.gone_at = 0;
                entry.reported = None;
                // 换了对话，上一轮留下的东西一个都不能带过去：起点、写过字、等确认、
                // 完成时刻、岛上那张卡。落盘的起点也要跟着删——那份是旧会话的。
                forget_round_of(entry);
            }
            entry.last_seen = now;
        }
        None => {
            let mut entry = Tracked {
                id: SESSION_ID.to_string(),
                hwnd: Some(window.hwnd),
                title: window.title.clone(),
                exe: window.exe.clone(),
                last_seen: now,
                changed: now,
                generating: None,
                signature: None,
                busy: None,
                active_at: now,
                scanned_at: 0,
                was_foreground: false,
                stop_at: 0,
                gone_at: 0,
                reported: None,
                notified: false,
                waiting: None,
                finished_at: 0,
                logged_at: now,
                started_at: 0,
                wrote: false,
                saved_at: 0,
                poll_ms: 3_000,
                why: "start".into(),
            };
            // 插件刚起来：上一轮的起点还在盘上就接回来，别把一轮 20 分钟报成 11 分钟。
            resume_round(&mut entry, now);
            tracked.push(entry);
        }
    }
}


/// 这一轮的起点落在盘上的一行字：`<开始毫秒> <写没写过字> <落盘毫秒> <会话指纹>`。
///
/// 为什么要落盘：插件跟着岛屿重启过好几回（换版本、岛上点重启），一重启内存里的
/// `started_at` 就归零，20 分钟的一轮会被报成"用了 11 分钟"——用户一眼就看出来不对。
/// 重启后两分钟内接回来，还是同一轮就接着算；过了这个窗口就当没接过，宁可不给数字。
///
/// 会话指纹是标题的哈希：切过对话之后，盘上那一行属于上一个对话，接回来就会张冠李戴。
fn round_state_path() -> std::path::PathBuf {
    std::env::temp_dir().join("doubao-sessions-round.txt")
}

/// 标题的指纹。只用来认"还是不是同一个对话"，不需要抗碰撞，稳定就行。
fn title_fingerprint(title: &str) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    title.hash(&mut hasher);
    hasher.finish()
}

fn save_round(started_at: i64, wrote: bool, title: &str) {
    save_round_at(&round_state_path(), started_at, wrote, title);
}

/// 落盘本体。路径单独传进来，测试才能各用一个文件：正式运行的那个文件会被正在跑的插件
/// 每轮读删，测试要是共用它，就会互相把对方的记录删掉。
fn save_round_at(path: &Path, started_at: i64, wrote: bool, title: &str) {
    let now = fly_island_plugin_sdk::now();
    let _ = std::fs::write(
        path,
        format!(
            "{started_at} {} {now} {}",
            if wrote { 1 } else { 0 },
            title_fingerprint(title)
        ),
    );
}

/// 把盘上这一轮的记录删掉，并把内存里属于这一轮的东西清干净。
///
/// 什么时候必须删：回合写完、窗口关掉、换了对话。宿主每次改插件设置都会重启插件进程，
/// 留下的旧记录会在 2 分钟内被当成"还在写"接回来，然后隔着 25 秒再响一声假的"写完了"。
fn forget_round_of(entry: &mut Tracked) {
    forget_round_at(&round_state_path(), entry);
}

fn forget_round_at(path: &Path, entry: &mut Tracked) {
    let _ = std::fs::remove_file(path);
    entry.started_at = 0;
    entry.wrote = false;
    entry.saved_at = 0;
    entry.finished_at = 0;
    entry.waiting = None;
    entry.notified = false;
}

/// 回合刚写完的那一帧：只把盘上的起点记录删掉，内存里这一轮的东西先留着。
///
/// 这里要是跟着 [`forget_round_of`] 一样把 `wrote / started_at / finished_at / notified`
/// 一起清零，紧接着立卡那一段就会把刚立起来的完成提醒当场掐掉。内存里的字段等用户切回
/// 豆包、关窗、换对话（走 [`forget_round_of`]）或者新一轮开始再清。
fn drop_round_file(entry: &mut Tracked) {
    drop_round_file_at(&round_state_path(), entry);
}

fn drop_round_file_at(path: &Path, entry: &mut Tracked) {
    let _ = std::fs::remove_file(path);
    entry.saved_at = 0;
}

fn resume_round(entry: &mut Tracked, now: i64) {
    resume_round_at(&round_state_path(), entry, now);
}

fn resume_round_at(path: &Path, entry: &mut Tracked, now: i64) {
    let Ok(text) = std::fs::read_to_string(path) else {
        return;
    };
    let mut parts = text.split_whitespace();
    let (Some(started_at), Some(wrote), Some(saved_at), Some(fingerprint)) =
        (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return;
    };
    let (Ok(started_at), Ok(saved_at), Ok(fingerprint)) = (
        started_at.parse::<i64>(),
        saved_at.parse::<i64>(),
        fingerprint.parse::<u64>(),
    ) else {
        return;
    };
    // 盘上那一行是别的对话留下的，不接：接回来会把这一轮 20 分钟报成上一轮的时长。
    if fingerprint != title_fingerprint(&entry.title) {
        return;
    }
    if started_at <= 0 || now - saved_at > RESUME_MS {
        return;
    }
    entry.started_at = started_at;
    entry.wrote = wrote == "1";
    // 接回来的时候先把状态当成"还在写"，让下面几帧去纠正：真在写就接着 running，
    // 已经写完了就按静默收尾——这样它还是会给一次完成提醒，只是晚了几十秒。
    entry.generating = Some(true);
    entry.active_at = now;
    entry.why = "resume".into();
}

/// 只有刚重启的这几秒里才值得接回上一轮；再久就分不清"这一轮还在写"还是"早就写完了"。
const RESUME_MS: i64 = 120_000;

/// 落盘的节流：一轮里每 30 秒记一次就够，重启最多丢半分钟。
const SAVE_MS: i64 = 30_000;

/// 设置里的刷新间隔（3/5/10 秒）换成毫秒。认不出来就按 5 秒。
fn interval_ms(settings: &Value) -> i64 {
    settings["interval"]
        .as_str()
        .and_then(|value| value.trim().parse::<i64>().ok())
        .filter(|seconds| (1..=60).contains(seconds))
        .unwrap_or(5)
        * 1000
}

/// 这张"这一轮写完了"的卡。
///
/// `receivedAt` 必须是这一轮写完的那一刻，**不能**每一轮都写 `now()`：宿主拿这个时间
/// 判断"这条消息还新不新"——折叠岛的预览 8 秒过期，过期才肯自己贴回去。5 秒重发一次、
/// 每次都是新时间，预览就永远不过期，岛被锁在预览态、也不再自动贴边；宿主还会因为
/// 内容每轮都在变而持续推送全量刷新。
fn finish_notice(entry: &Tracked) -> Value {
    json!({
        "id": format!("finished-{}", entry.id),
        "sourceId": format!("doubao-sessions-{}", entry.id),
        "appName": "豆包",
        "icon": "doubao-sessions",
        "title": entry.title,
        "body": finished_body(entry.started_at, entry.finished_at),
        "receivedAt": entry.finished_at,
        "action": format!("focus:{}", entry.id),
    })
}

fn poll(settings: &Value) -> Result<Value, String> {
    // 总开关关掉就只停发布，岛上的卡片随之消失；跟踪表不清，重新打开开关时正在运行的豆包
    // 还能接回原来那张卡，而不是从零重建一张。
    if !enabled(settings) {
        return Ok(fly_island_plugin_sdk::empty());
    }

    let windows = scan();
    let now = fly_island_plugin_sdk::now();
    let foreground = unsafe { GetForegroundWindow() }.0 as isize;
    let mut tracked = TRACKED.lock().unwrap_or_else(PoisonError::into_inner);
    sync_with(&mut tracked, &windows, foreground, now);

    let gap = interval_ms(settings);
    for entry in tracked.iter_mut() {
        if !scan_due(entry, foreground, now) {
            continue;
        }
        // 停止键的记忆按真实扫描间隔放大：后台那次是 9 秒一跳，前台是设置里的值。
        entry.poll_ms = if entry.hwnd == Some(foreground) {
            gap
        } else {
            gap.max(BACKGROUND_SCAN_MS)
        };
        let observed = entry.hwnd.and_then(uia::observe);
        watch(entry, observed.as_ref(), foreground, now);
        // 还在写的这一轮把起点记到盘上，重启后接得回来。写完就把盘上那份删掉——留着的话，
        // 宿主 2 分钟内重启插件（改任何设置都会重启）会把这个回合接回来，再响一声。
        // 注意这里只删盘上的记录，不清内存：刚写完这一帧还要靠内存里的字段立卡和展示。
        if entry.generating == Some(true) {
            if now - entry.saved_at >= SAVE_MS {
                entry.saved_at = now;
                save_round(entry.started_at, entry.wrote, &entry.title);
            }
        } else {
            drop_round_file(entry);
        }
    }

    // 窗口还开着的条目永远留着；已经关掉的按设置的时间过期。keep 设成 0 只是"关掉就消失"，
    // 不能把正在用的卡片也一起清掉。
    let keep_ms = keep_minutes(settings) * 60_000;
    tracked.retain(|entry| should_keep(entry.hwnd.is_some(), now - entry.last_seen, keep_ms));

    let mut sessions: Vec<Value> = Vec::new();
    let mut notifications: Vec<Value> = Vec::new();
    for entry in tracked.iter_mut() {
        let alive = entry.hwnd.is_some();
        let status = status_of(alive, entry.generating, entry.waiting.is_some());
        // 完成提醒：这一轮刚写完，而人正在别的地方干活。这时候立一张卡，回到岛上就能看见
        // 是哪一句话写完了。人本来就守着豆包的时候不立——他看得见，卡片只是噪音。
        let raised = !entry.notified;
        entry.notified = kept_notified(
            entry.notified,
            entry.reported.as_deref(),
            status,
            entry.hwnd == Some(foreground),
        );
        // 用完时要在立卡那一瞬间定死。卡片每轮都会重发一次（宿主按最新一条显示），
        // 要是拿 `now` 去算，那个秒数就会一直往上爬——看起来像这一轮还没写完。
        if entry.notified && raised {
            entry.finished_at = now;
        }
        // 一次只改节点数的抖动也能凑出一个"回合"。这一轮一个字的没说上，就不许立卡：
        // 人什么都没做，岛上却自己冒出"这一轮写完了"，比不提醒更糟。
        if entry.notified && !entry.wrote {
            entry.notified = false;
        }
        if entry.notified && notify_enabled(settings) {
            notifications.push(finish_notice(entry));
        }
        record_trace(entry.reported.as_deref(), status, &entry.why);
        heartbeat(entry, now);
        entry.reported = Some(status.to_string());
        // 报 `changed` 而不是 `now`：宿主的归档只记这一个时间点，报 `now` 等于每轮都声明
        // "这个对话又动了一次"，用户归档的卡片 5 秒后就会被放回列表。
        //
        // 一轮写完也一样不改它：宿主把"这一轮什么时候开始的"也记成这个值，每写一轮就推进
        // 一次，等于每轮都宣布"又来了一轮没看的"，结果就是每轮结束都响一声。
        sessions.push(session(
            &entry.id,
            &entry.title,
            None,
            status,
            entry.changed,
            Some(&format!("focus:{}", entry.id)),
        ));
    }
    sessions.sort_by_key(|item| std::cmp::Reverse(item["updatedAt"].as_i64().unwrap_or(0)));

    Ok(json!({"quota": [], "sessions": sessions, "notifications": notifications}))
}

/// 该用哪个程序把豆包拉起来。
///
/// 窗口所属的进程是 `...\Application\app\Doubao.exe`，但那个程序不能直接开：官方入口是上一层的
/// `...\Application\Doubao.exe`（启动器），它会把工作目录设好、带上 `--start_time=...` 再起真正的
/// 应用。直接起 app 目录里那个，窗口能出来但标题空着、页面加载不出来，看上去就是卡死。
///
/// 所以记录的是应用路径，启动时换回启动器；布局不是 `app` 子目录时按原路径启动。
fn launch_path(exe: &str) -> PathBuf {
    let app = Path::new(exe);
    let inside_app_dir = app
        .parent()
        .and_then(Path::file_name)
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.eq_ignore_ascii_case("app"));
    match (inside_app_dir, app.parent().and_then(Path::parent)) {
        (true, Some(root)) => root.join(PROCESS),
        _ => app.to_path_buf(),
    }
}

/// 点卡片：窗口还在就带到前台，被关掉了就把它重新拉起来再带到前台。
fn action(action_id: &str, settings: &Value) -> Result<Value, String> {
    if !enabled(settings) {
        return Err("插件已在设置里关闭".into());
    }
    let wanted = action_session_id(action_id);
    let (recorded, exe) = {
        let tracked = TRACKED.lock().unwrap_or_else(PoisonError::into_inner);
        let entry = tracked
            .iter()
            .find(|entry| entry.id == wanted)
            .ok_or_else(|| format!("未知会话：{wanted}"))?;
        (entry.hwnd, entry.exe.clone())
    };

    // 记下来的句柄可能已经过期（豆包中途重启过）：以这次扫描为准，凭句柄找到就按句柄，
    // 找不到就按同样的规则重选一个豆包窗口（前台优先、其次句柄最小）。身份是应用级的，
    // 所以这里不存在认错对话的问题。
    let windows = scan();
    let matched = recorded.filter(|hwnd| windows.iter().any(|window| window.hwnd == *hwnd));
    let target = matched.or_else(|| best_window(&windows, 0).map(|window| window.hwnd));
    // 句柄这次没扫到（刚好在换窗口）时按"在屏幕上"处理：聚焦那套动作对可见窗口是安全的。
    let state = target.map(|hwnd| {
        windows
            .iter()
            .find(|window| window.hwnd == hwnd)
            .is_none_or(|window| window.frame.visible)
    });

    match reach(state) {
        // 窗口就在屏幕上（最小化也算）：直接带到前台，这条路一直是好的。
        Reach::Focus => {
            let focused = unsafe { focus_window(HWND(target.unwrap_or_default() as *mut _)) };
            // 不打日志里的会话标题：标题就是用户在豆包里聊的东西，不该落到磁盘上。
            eprintln!(
                "doubao-sessions: focused{}",
                if matched.is_some() {
                    ""
                } else {
                    " reopened window"
                }
            );
            if !focused {
                eprintln!(
                    "doubao-sessions: focus requested but another window kept the foreground"
                );
            }
            Ok(json!(true))
        }
        // 窗口还在，只是被收进了托盘：不替它 ShowWindow，交给豆包自己。
        Reach::Wake => {
            eprintln!("doubao-sessions: window sits in the tray, asking Doubao to show it");
            launch_and_reveal(&exe, SETTLE_WAKE)
        }
        // 一个窗口都没有：豆包真的退出了，重新启动。
        Reach::Launch => launch_and_reveal(&exe, SETTLE_LAUNCH),
    }
}

/// 点卡片时的三种处境：窗口在屏幕上、窗口在托盘里、豆包根本没开。
#[derive(Debug, PartialEq, Eq)]
enum Reach {
    Focus,
    Wake,
    Launch,
}

fn reach(visible: Option<bool>) -> Reach {
    match visible {
        Some(true) => Reach::Focus,
        Some(false) => Reach::Wake,
        None => Reach::Launch,
    }
}

/// 请豆包自己把窗口显示出来：调官方启动器再起一个实例。
///
/// 豆包是单实例的，第二个实例发现第一个已经在跑，就把"显示窗口"的请求转过去，然后自己退出；
/// 这跟双击桌面图标是完全同一套动作，所以结果也一致。
///
/// 之所以不直接对那个藏起来的窗口调 `ShowWindowAsync(SW_SHOW)`：窗口确实会出现在屏幕上，
/// 但豆包内部仍认为自己没显示，页面就停在上一次的画面不再重绘——用户看到的就是"界面卡死，
/// 只能从桌面重新进入"。
fn launch_and_reveal(exe: &str, settle: Duration) -> Result<Value, String> {
    if exe.is_empty() {
        return Err("读不到豆包的可执行文件路径，无法自动启动".into());
    }
    let launcher = launch_path(exe);
    launcher::start(&launcher)?;

    // 等主窗口自己显示出来。这段时间一次都不碰它：几十像素的辅助窗口、以及还没画出第一帧的
    // 页面，都不该被改成可见或抢前台——那会让窗口停在第一帧上不再重绘。
    let deadline = std::time::Instant::now() + LAUNCH_WAIT;
    let mut shown = None;
    while std::time::Instant::now() < deadline {
        std::thread::sleep(LAUNCH_POLL);
        if let Some(window) = shown_window(&scan(), 0) {
            shown = Some(window.hwnd);
            break;
        }
    }
    let Some(hwnd) = shown else {
        // 等到头也没看到正常显示的窗口：这时候没有更好的办法，只能按老方式把窗口放出来，
        // 至少别让这次点击什么都没发生。
        if let Some(window) = best_window(&scan(), 0) {
            let _ = unsafe { focus_window(HWND(window.hwnd as *mut _)) };
            eprintln!("doubao-sessions: window never showed on its own, restored it");
            return Ok(json!(true));
        }
        return Err("豆包窗口未出现，请手动打开豆包。".into());
    };

    // 窗口出来了，再等它把第一帧画完，然后只做一次温和聚焦。
    std::thread::sleep(settle);
    let focused = unsafe { reveal_window(HWND(hwnd as *mut _)) };
    eprintln!(
        "doubao-sessions: window is up and {}",
        if focused {
            "focused"
        } else {
            "left the foreground alone"
        }
    );
    Ok(json!(true))
}

#[cfg(test)]
mod tests;
