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
    sync::{Mutex, PoisonError},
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
mod window;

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

/// 界面不动多久才算这一轮写完了。
///
/// 这个窗口能压到 25 秒，是因为「还在写」不再靠猜：豆包把每一个跑着的工具画成
/// `已处理 4 分 12 秒`，计时每秒跳一次（见 [`uia::Observed::busy`]）。插件跑命令、编译
/// 那段时间界面的字一个都不涨，那张卡片的计时却一直在跳，所以长工具不会被算成静默——
/// 以前正是这一点逼着窗口开到 40 秒。
///
/// 剩下要留的余量是"工具跑完了、模型在想下一句话"这一段：那几秒里既没有卡片在跳，也还没
/// 有字出来，全靠这个窗口兜住。宿主那边还有 6 秒确认期，翻回来就不会响，所以窗口短一点
/// 顶多让人晚听几秒；窗口过长则会实实在在拖着完成提醒。
const QUIET_MS: i64 = 25_000;

/// 停止键消失之后再观察这么久才认"写完了"：生成结束时界面会连着重排好几帧，
/// 单帧没看到停止键不算数。一次轮询就是这个长度。
const STOP_SETTLE_MS: i64 = 3_000;

/// 停止键的记忆只在这段时间内有效。超过它，这条"刚看过停止键"的证据就过期了——
/// 不然上一轮留下的记忆会在几分钟后随便哪一帧不动的界面上触发一次假的"写完了"。
const STOP_MEMORY_MS: i64 = STOP_SETTLE_MS * 2;

/// 豆包不在前台时，看界面树的间隔。注意这不是轮询间隔——轮询照常按设置走，
/// 只是把那次约 33ms 的界面树遍历匀开：前台每轮都看，后台每 9 秒看一次。
///
/// 后台那一次不能省。省掉之后，任何一次"在后台误判成结束"都会变成永久结束，
/// 因为不会再有下一次观测把它翻回来。
const BACKGROUND_SCAN_MS: i64 = 9_000;

/// 卡片身份。豆包是单窗口应用，一个应用就只有一张卡：标题跟着当前对话变，重启换个句柄，
/// 这张卡还是它。身份不掺标题和句柄，所以改名、重启都不会分裂出幽灵卡片。
const SESSION_ID: &str = "doubao";

#[derive(Clone)]
struct Tracked {
    /// 卡片身份，恒为 `SESSION_ID`。
    id: String,
    /// 当前绑定的窗口；豆包关掉后是 None，卡片转成"已结束"继续倒计时。
    hwnd: Option<isize>,
    /// 展示数据：窗口标题里那个会话名，随时会被新对话覆盖。
    title: String,
    /// 进程完整路径，豆包被关掉后用它重新拉起；读不到时为空串。
    exe: String,
    /// 最近一次看到这个窗口还开着的时刻，只用来算 `keep` 倒计时。
    last_seen: i64,
    /// 这个会话最近一次真的变了（换了对话、窗口重新出现、刚被认出来）的时刻。
    ///
    /// 它有两个读者：卡片的"多久之前"，以及宿主判断这张卡是不是"又开始了新一轮"。后者是
    /// 归档能不能站得住的关键——宿主把归档点记成这个值，之后只要它变大，就把卡片放回列表。
    /// 所以每轮刷新都不能让它往前走，否则归档完 5 秒卡片又滑回来。
    changed: i64,
    /// 这一轮判下来的结论：`None` 是还没观测过，`Some(true)` 是还在写。
    generating: Option<bool>,
    /// 上一轮看到的界面摘要（节点数 + 字数），用来判断界面有没有往前走。
    signature: Option<uia::Signature>,
    /// 上一次真的看到界面往前走的时刻；"静默多久"从这里算起。
    active_at: i64,
    /// 上一次遍历界面树的时刻，用来给后台降频。
    scanned_at: i64,
    /// 上一轮豆包是不是在前台，用来认出"刚切回前台"的那一帧。
    was_foreground: bool,
    /// 这一帧屏幕上那些还在跑的 已处理 X 秒 卡片。两帧一比就知道计时有没有在跳。
    busy: Option<String>,
    /// 最近一次看到停止键的时刻（0 表示这一轮没看见过）。
    stop_at: i64,
    /// 停止键消失之后，从什么时候开始一直在消失（0 表示此刻还看得见）。
    gone_at: i64,
    /// 上一次报给宿主的状态，用来只在切换时写一行日志。
    reported: Option<String>,
    /// 岛上是不是还挂着"这一轮写完了"的提醒卡。人一回豆包就清掉。
    notified: bool,
    /// 这一帧为什么判成这样（`tick 已处理 18 秒` / `chars +37` / `quiet 26s` / `ended`）。
    ///
    /// 只写进状态日志。没有这一栏的时候，灯亮灯灭只能靠猜是哪条规则触发的——
    /// 猜错一次就是半小时。
    why: String,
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

/// 设置里的 `keep` 是分钟数；缺省或非法值退回 5 分钟，超范围夹到 0~24 小时。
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
fn sync(tracked: &mut Vec<Tracked>, windows: &[Seen], foreground: isize, now: i64) {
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
            }
            entry.last_seen = now;
        }
        None => tracked.push(Tracked {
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
            why: "start".into(),
        }),
    }
}

/// 这一轮判完了：窗口开着、并且界面还在写，才算 running。
///
/// 不能"窗口开着就 running"：豆包是个常开的窗口，那样卡片永远 running，岛屿永远收不回去，
/// 宿主也永远认为这一轮没结束——一条完成提醒都发不出来。
fn status_of(alive: bool, generating: Option<bool>) -> &'static str {
    if !alive {
        "completed"
    } else if generating == Some(true) {
        "running"
    } else {
        "completed"
    }
}

/// 这一帧要不要去读界面树。
///
/// 豆包在前台就每轮都读，这是省电之外的正事：状态要跟得上。不在前台就降到十几秒一次，
/// 但**一定要读**——只要"看"这个动作本身可以被省掉，就一定会出现下面这种卡死：
/// 人在终端里敲命令，豆包在后台，某一次降频扫描撞上模型正在想事的十几秒，判了 completed，
/// 然后因为"已经不在写"连降频扫描都停了，于是它的窗口再亮起来也没人看，灯一直灰着、
/// 岛也不贴回来。状态是可以回头的，扫描不能只做单程。
fn scan_due(entry: &Tracked, foreground: isize, now: i64) -> bool {
    match entry.hwnd {
        None => false,
        Some(hwnd) => hwnd == foreground || now - entry.scanned_at >= BACKGROUND_SCAN_MS,
    }
}

/// 看一眼界面，更新"这一轮还在不在写"。
///
/// 两个刻意的取舍：
///
/// - 刚切回前台的那一帧只当新基线，不参与判定。否则离开这段时间攒下的字数增长会被当成
///   "刚刚在写"，白亮一次灯、还多响一声。
/// - 界面读不出来（窗口正在重排、UIA 打不开）时保持上一次的结论。一帧都看不到就改口，
///   等于把一次正常生成判成写完。
///
/// 界面这一帧看到了什么由调用方读好传进来，这里只管"这一帧怎么判"——这样这段判定逻辑
/// 不依赖 Windows，可以在任何机器上拿一串时间线喂它跑。
fn watch(entry: &mut Tracked, observed: Option<&uia::Observed>, foreground: isize, now: i64) {
    let Some(hwnd) = entry.hwnd else {
        return;
    };
    let frontmost = hwnd == foreground;
    let just_returned = frontmost && !entry.was_foreground;
    entry.was_foreground = frontmost;
    entry.scanned_at = now;
    let Some(seen) = observed else {
        entry.why = "no-tree".into();
        return;
    };
    let signature = seen.signature();
    let stopping = seen.stopping();

    if just_returned {
        entry.signature = Some(signature);
        entry.why = "returned".into();
        if stopping {
            entry.stop_at = now;
            entry.gone_at = 0;
        }
        if entry.generating.is_none() {
            entry.generating = Some(stopping);
            entry.active_at = now;
        }
        return;
    }

    // 界面比上一帧往前走了一点：节点重排、字数涨了几个，或者正在跑的工具卡片计时又跳了。
    let busy = seen.busy();
    let was_busy = entry.busy.is_some();
    let busy_ticking = match (&entry.busy, &busy) {
        (Some(last), Some(current)) => last != current,
        // 刚冒出来一张正在跑的卡片：新一轮的操作开始了。
        (None, Some(_)) => true,
        _ => false,
    };
    let grew = entry
        .signature
        .map(|last| signature.chars as i64 - last.chars as i64);
    let reshuffled = entry.signature.is_some_and(|last| last.nodes != signature.nodes);
    let moved = busy_ticking || reshuffled || grew.is_some_and(|by| by > uia::MOVE_CHARS as i64);

    // 上一轮已经结束、这一帧又开始长了：是一个新回合，把上一轮留下的停止键记忆清掉。
    // 不清的话，新回合刚开始、停止键还没挂上来的那几秒，"停止键不见了 + 界面没动"会立刻
    // 判成又结束了一次——卡片会先亮一下灰。
    if moved && entry.generating == Some(false) {
        entry.stop_at = 0;
        entry.gone_at = 0;
        entry.active_at = now;
    }

    // 停止键"看过、然后不见了、并且界面也不再长"——比"静默够久"硬得多，这一下就是写完了。
    // 关键在停止键在工具阶段其实一直在（请求还没回来），所以它消失多半是真的收尾了；
    // 万一看不到这个键（豆包换了控件），下面还有静默兜底。
    if stopping {
        entry.stop_at = now;
        entry.gone_at = 0;
    } else if entry.stop_at > 0 && entry.gone_at == 0 {
        entry.gone_at = now;
    }
    // 三个条件同时成立才算"这一下真写完了"：停止键是刚看到的（记忆没过期）、之后连着
    // 两帧都看不到它、界面也不再长。只看"看不到停止键"不行——上一轮的记忆过期之后，
    // 几十分钟后随便哪一帧静止的界面都会被判成又结束一次。
    let stop_fresh = entry.stop_at > 0 && now - entry.stop_at <= STOP_MEMORY_MS;
    let ended = stop_fresh && entry.gone_at > 0 && now - entry.gone_at >= STOP_SETTLE_MS && !moved;

    // 一张工具卡片刚跑完（`已处理` 换成了 `共用时`）：这一刻模型正要接着说话，静默从这里
    // 重新算。不然刚跑完一个长命令、模型还没来得及开口的那几秒会被算进静默。
    if was_busy && busy.is_none() && entry.generating == Some(true) {
        entry.active_at = now;
    }

    let quiet = if ended {
        QUIET_MS
    } else {
        now - entry.active_at
    };
    let writing = uia::verdict(entry.generating, stopping, moved, quiet, QUIET_MS);
    if writing && (stopping || moved) {
        entry.active_at = now;
    }
    entry.why = if ended {
        "ended".to_string()
    } else if busy_ticking {
        format!("tick {}", busy.as_deref().unwrap_or("-"))
    } else if grew.is_some_and(|by| by > uia::MOVE_CHARS as i64) {
        format!("chars {:+}", grew.unwrap_or(0))
    } else if reshuffled {
        format!("nodes {}", signature.nodes)
    } else {
        format!("quiet {}s", quiet / 1000)
    };
    entry.signature = Some(signature);
    entry.busy = busy;
    entry.generating = Some(writing);
}

/// 状态日志的上限。只在切换时写，但插件要常驻好几天，攒下来也不该无界增长。
const TRACE_LIMIT: u64 = 512 * 1024;

/// 状态一换就往 `%TEMP%\doubao-sessions-status.log` 记一行：插件的 stderr 不落盘，
/// 这行是事后判断"灯为什么亮/为什么响"的唯一凭据。只在切换时写，量很小。
///
/// 每行形如 `<毫秒> <状态> <缘由>`。缘由必须是"这一帧到底看到了什么"，
/// 而不是"我认为它在写"——排查的时候要能用它把假响的每一步倒推出来。
fn record_trace(previous: Option<&str>, next: &str, why: &str) {
    use std::io::Write;
    if previous == Some(next) {
        return;
    }
    eprintln!("doubao-sessions: {next} ({why})");
    let path = std::env::temp_dir().join("doubao-sessions-status.log");
    if std::fs::metadata(&path).is_ok_and(|meta| meta.len() > TRACE_LIMIT) {
        let _ = std::fs::remove_file(&path);
    }
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
    {
        let _ = writeln!(file, "{} {next} {why}", fly_island_plugin_sdk::now());
    }
}

/// 岛上那张"这一轮写完了"的提醒卡，这一帧该不该留着。
///
/// 三个条件缺一不可，而且都不许靠猜：
///
/// - 人不在豆包这边（`frontmost` 为假）。人在的时候他自己看得见答完了，再立一张卡只是噪音；
///   他切回来的那一刻也要立刻撤掉，不然卡片会一直挂到天荒地老。
/// - 这一次是真的从"在写"落到"写完了"（`previous` 是 running）。启动时第一次报 completed
///   不算，那是"我不知道里面什么情况"，不是"刚刚写完"。
/// - 宿主只认写完（completed）——running 期间立卡等于提前庆祝。
fn kept_notified(notified: bool, previous: Option<&str>, status: &str, frontmost: bool) -> bool {
    if frontmost {
        return false;
    }
    if previous == Some("running") && status == "completed" {
        return true;
    }
    notified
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
    sync(&mut tracked, &windows, foreground, now);

    for entry in tracked.iter_mut() {
        if !scan_due(entry, foreground, now) {
            continue;
        }
        let observed = entry.hwnd.and_then(uia::observe);
        watch(entry, observed.as_ref(), foreground, now);
    }

    // 窗口还开着的条目永远留着；已经关掉的按设置的时间过期。keep 设成 0 只是"关掉就消失"，
    // 不能把正在用的卡片也一起清掉。
    let keep_ms = keep_minutes(settings) * 60_000;
    tracked.retain(|entry| should_keep(entry.hwnd.is_some(), now - entry.last_seen, keep_ms));

    let mut sessions: Vec<Value> = Vec::new();
    let mut notifications: Vec<Value> = Vec::new();
    for entry in tracked.iter_mut() {
        let alive = entry.hwnd.is_some();
        let status = status_of(alive, entry.generating);
        // 完成提醒：这一轮刚写完，而人正在别的地方干活。这时候立一张卡，回到岛上就能看见
        // 是哪一句话写完了。人本来就守着豆包的时候不立——他看得见，卡片只是噪音。
        entry.notified = kept_notified(
            entry.notified,
            entry.reported.as_deref(),
            status,
            entry.hwnd == Some(foreground),
        );
        if entry.notified {
            notifications.push(fly_island_plugin_sdk::notification(
                &format!("finished-{}", entry.id),
                &format!("doubao-sessions-{}", entry.id),
                "豆包",
                "doubao-sessions",
                &entry.title,
                "这一轮写完了",
                Some(&format!("focus:{}", entry.id)),
            ));
        }
        record_trace(entry.reported.as_deref(), status, &entry.why);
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
