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
//!   再核对签名证书的指纹（或主体全名精确匹配），都过了才启动，否则报错让人手动打开。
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

use fly_island_plugin_sdk::{json, run, session, Value};
use window::{best_window, focus_window, reveal_window, shown_window, window_frame, Frame};
use std::{
    collections::HashMap,
    ffi::c_void,
    mem::size_of,
    os::windows::ffi::OsStrExt,
    path::{Path, PathBuf},
    sync::{Mutex, PoisonError},
    time::Duration,
};
use windows::{
    core::{BOOL, PCWSTR, PWSTR},
    Win32::{
        Foundation::{CloseHandle, HANDLE, HWND, LPARAM},
        Security::{
            Cryptography::{
                CertCloseStore, CertFindCertificateInStore, CertFreeCertificateContext,
                CertGetCertificateContextProperty, CertGetNameStringW, CryptMsgClose,
                CryptMsgGetParam, CryptQueryObject, CERT_CONTEXT, CERT_FIND_SUBJECT_CERT, CERT_INFO,
                CERT_NAME_SIMPLE_DISPLAY_TYPE, CERT_QUERY_CONTENT_FLAG_PKCS7_SIGNED_EMBED,
                CERT_QUERY_FORMAT_FLAG_BINARY, CERT_QUERY_OBJECT_FILE, CERT_SHA1_HASH_PROP_ID,
                CMSG_SIGNER_INFO, CMSG_SIGNER_INFO_PARAM, HCERTSTORE, PKCS_7_ASN_ENCODING,
                X509_ASN_ENCODING,
            },
            WinTrust::{
                WinVerifyTrust, WINTRUST_ACTION_GENERIC_VERIFY_V2, WINTRUST_DATA,
                WINTRUST_DATA_0, WINTRUST_DATA_PROVIDER_FLAGS, WINTRUST_FILE_INFO,
                WTD_CACHE_ONLY_URL_RETRIEVAL, WTD_CHOICE_FILE, WTD_REVOKE_NONE, WTD_SAFER_FLAG,
                WTD_STATEACTION_CLOSE, WTD_STATEACTION_VERIFY, WTD_UICONTEXT_EXECUTE, WTD_UI_NONE,
            },
        },
        System::{
            Diagnostics::ToolHelp::{
                CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
                TH32CS_SNAPPROCESS,
            },
            Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_FORMAT, PROCESS_QUERY_LIMITED_INFORMATION},
        },
        UI::WindowsAndMessaging::*,
    },
};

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
    let name = Path::new(&full).file_name()?.to_str()?;
    name.eq_ignore_ascii_case(PROCESS).then_some(full)
}

/// 所有进程的映像名（pid → 名字），一次扫描只拍一张快照。快照不打开目标进程，所以管理员
/// 权限、受保护的豆包也查得到名字。放在枚举窗口之前拍，避免在 `EnumWindows` 回调里做系统枚举。
fn process_images() -> HashMap<u32, String> {
    let mut images = HashMap::new();
    let snapshot = match unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) } {
        Ok(snapshot) => snapshot,
        Err(_) => return images,
    };
    let mut entry =
        PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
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
        return Some(path);
    }
    match image {
        // 名字对得上：窗口确实还在，只是拿不到完整路径，暂时不能自动拉起。
        Some(name) if name.eq_ignore_ascii_case(PROCESS) => Some(String::new()),
        _ => None,
    }
}

/// 这个窗口背后是不是豆包。返回 `Some(路径)` / `Some("")`（是豆包、路径未知），
/// 确认不了或者确认是别的程序都返回 `None`。
fn doubao_owner(pid: u32, images: &HashMap<u32, String>) -> Option<String> {
    owner_verdict(unsafe { process_exe(pid) }, images.get(&pid).cloned())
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
    images: HashMap<u32, String>,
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
            if let Some(exe) = doubao_owner(pid, &search.images) {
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
    let mut search = Search { found: Vec::new(), images: process_images() };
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
            entry.last_seen = now;
        }
        None => tracked.push(Tracked {
            id: SESSION_ID.to_string(),
            hwnd: Some(window.hwnd),
            title: window.title.clone(),
            exe: window.exe.clone(),
            last_seen: now,
            changed: now,
        }),
    }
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

    // 窗口还开着的条目永远留着；已经关掉的按设置的时间过期。keep 设成 0 只是"关掉就消失"，
    // 不能把正在用的卡片也一起清掉。
    let keep_ms = keep_minutes(settings) * 60_000;
    tracked.retain(|entry| should_keep(entry.hwnd.is_some(), now - entry.last_seen, keep_ms));

    let mut sessions: Vec<Value> = Vec::new();
    for entry in tracked.iter() {
        // 豆包是单窗口应用，窗口还在就等于这个会话还开着；只有窗口没了才算结束。
        let alive = entry.hwnd.is_some();
        let status = if alive { "running" } else { "completed" };
        // 报 `changed` 而不是 `now`：宿主的归档只记这一个时间点，报 `now` 等于每轮都声明
        // "这个对话又动了一次"，用户归档的卡片 5 秒后就会被放回列表。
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

    Ok(json!({"quota": [], "sessions": sessions, "notifications": []}))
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

/// 第一道筛：路径存在、是普通文件、文件名确实是 `Doubao.exe`。这一步只挡明显的错路径，
/// 挡不住"同名程序被放到这个位置"，真正的身份判断在 [`trusted_launcher`]。
fn looks_like_doubao(exe: &str) -> bool {
    let path = Path::new(exe);
    let named_right = path
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.eq_ignore_ascii_case(PROCESS));
    named_right && std::fs::metadata(path).map(|meta| meta.is_file()).unwrap_or(false)
}

/// 已知的豆包签名证书指纹（SHA-1，大写十六进制）。这条来自实测的官方安装包：签名主体
/// 「北京春田知韵科技有限公司」，DigiCert 代码签名 CA 签发。指纹是精确比较，不做字符串包含，
/// 所以"名字里带某个词"的其它证书进不来。
const KNOWN_THUMBPRINTS: [&str; 1] = ["5D37C15025DAF2656F152207714B7FA36753540A"];

/// 已知的签名主体全名，同样精确比较：豆包换证书但主体没变时仍可启动。
/// 豆包换代工主体或换证书时，上面两个名单要一起更新，否则插件会拒绝自动拉起。
const KNOWN_PUBLISHERS: [&str; 1] = ["北京春田知韵科技有限公司"];

/// 签名身份是否可信：证书指纹命中，或者主体全名精确命中。两者都不做子串匹配。
fn signer_is_known(publisher: &str, thumbprint: &str) -> bool {
    let thumbprint = thumbprint.trim().to_ascii_uppercase();
    KNOWN_THUMBPRINTS.contains(&thumbprint.as_str())
        || KNOWN_PUBLISHERS.iter().any(|known| publisher.trim() == *known)
}

/// 签名证书的身份：主体显示名 + 证书指纹。
struct Signer {
    publisher: String,
    thumbprint: String,
}

/// 验一次 Authenticode 签名并取出签名身份。签名无效、文件被改过或读取失败都返回 None。
///
/// 只验结构不验身份是不够的：把另一个同名程序放到这个路径，文件检查照样通过。所以这里既要
/// 签名有效（文件是发布者签下的那一份、没被替换内容），也要证书身份对得上。
fn signer_identity(path: &Path) -> Option<Signer> {
    if !signature_valid(path) {
        return None;
    }
    unsafe { signer_from_signature(path) }
}

/// 校验时固定的提供方标志。`WTD_CACHE_ONLY_URL_RETRIEVAL` 是这组里最关键的一条：
/// `WTD_REVOKE_NONE` 只关掉吊销检查，证书链缺中间证书时系统仍可能去 AIA 取一次，
/// 那就不算"不联网"了。限制成本机缓存后，链不完整只会让校验失败，退回手动打开。
const fn verify_flags() -> WINTRUST_DATA_PROVIDER_FLAGS {
    WINTRUST_DATA_PROVIDER_FLAGS(WTD_SAFER_FLAG.0 | WTD_CACHE_ONLY_URL_RETRIEVAL.0)
}

/// `WinVerifyTrust` 只做本地校验：不查吊销（`WTD_REVOKE_NONE`）、证书链只吃本机缓存
/// （见 [`verify_flags`]），所以插件确实不联网。
fn signature_valid(path: &Path) -> bool {
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    let mut file = WINTRUST_FILE_INFO {
        cbStruct: size_of::<WINTRUST_FILE_INFO>() as u32,
        pcwszFilePath: PCWSTR(wide.as_ptr()),
        hFile: HANDLE::default(),
        pgKnownSubject: std::ptr::null_mut(),
    };
    let mut data = WINTRUST_DATA {
        cbStruct: size_of::<WINTRUST_DATA>() as u32,
        pPolicyCallbackData: std::ptr::null_mut(),
        pSIPClientData: std::ptr::null_mut(),
        dwUIChoice: WTD_UI_NONE,
        fdwRevocationChecks: WTD_REVOKE_NONE,
        dwUnionChoice: WTD_CHOICE_FILE,
        Anonymous: WINTRUST_DATA_0 { pFile: &mut file },
        dwStateAction: WTD_STATEACTION_VERIFY,
        hWVTStateData: HANDLE::default(),
        pwszURLReference: PWSTR::null(),
        // 两个标志缺一不可：`WTD_REVOKE_NONE` 只是不查吊销，证书链本身仍可能为了补中间证书
        // 去 AIA 拉一次网络；`WTD_CACHE_ONLY_URL_RETRIEVAL` 把取证限制在本机缓存里，插件才是
        // 真的不联网。链不完整时校验直接失败，退回到"提示手动打开"。
        dwProvFlags: verify_flags(),
        dwUIContext: WTD_UICONTEXT_EXECUTE,
        pSignatureSettings: std::ptr::null_mut(),
    };
    let mut action = WINTRUST_ACTION_GENERIC_VERIFY_V2;
    let verdict = unsafe {
        WinVerifyTrust(HWND::default(), &mut action, (&mut data as *mut WINTRUST_DATA).cast())
    };
    // 校验结束必须再调一次 CLOSE，否则 trust 内部的状态数据会泄漏。
    data.dwStateAction = WTD_STATEACTION_CLOSE;
    let _ =
        unsafe { WinVerifyTrust(HWND::default(), &mut action, (&mut data as *mut WINTRUST_DATA).cast()) };
    verdict == 0
}

/// 打开嵌入的签名、找到签名者证书，取主体名与指纹。
unsafe fn signer_from_signature(path: &Path) -> Option<Signer> {
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    let mut store = HCERTSTORE::default();
    let mut message: *mut c_void = std::ptr::null_mut();
    // SAFETY: wide 以 NUL 结尾；store 与 message 由 CryptQueryObject 分配。
    unsafe {
        CryptQueryObject(
            CERT_QUERY_OBJECT_FILE,
            wide.as_ptr() as *const c_void,
            CERT_QUERY_CONTENT_FLAG_PKCS7_SIGNED_EMBED,
            CERT_QUERY_FORMAT_FLAG_BINARY,
            0,
            None,
            None,
            None,
            Some(&mut store),
            Some(&mut message),
            None,
        )
        .ok()?;
    }
    let identity = unsafe { signer_from_message(message, store) };
    if !message.is_null() {
        let _ = unsafe { CryptMsgClose(Some(message as *const c_void)) };
    }
    let _ = unsafe { CertCloseStore(Some(store), 0) };
    identity
}

/// 从签名消息里定位签名者证书；证书只在本次调用内有效，取完就释放。
unsafe fn signer_from_message(message: *mut c_void, store: HCERTSTORE) -> Option<Signer> {
    let mut size = 0u32;
    // SAFETY: 先问长度再取内容，两步都用同一个消息句柄。
    unsafe { CryptMsgGetParam(message as *const c_void, CMSG_SIGNER_INFO_PARAM, 0, None, &mut size) }
        .ok()?;
    if size == 0 {
        return None;
    }
    let mut raw = vec![0u8; size as usize];
    unsafe {
        CryptMsgGetParam(
            message as *const c_void,
            CMSG_SIGNER_INFO_PARAM,
            0,
            Some(raw.as_mut_ptr().cast()),
            &mut size,
        )
    }
    .ok()?;
    // 结构体按值读之前先确认缓冲够大：read_unaligned 会一次读满 size_of::<CMSG_SIGNER_INFO>()。
    if (size as usize) < size_of::<CMSG_SIGNER_INFO>() {
        return None;
    }
    // SAFETY: `Vec<u8>` 只保证 1 字节对齐，不能直接当 `CMSG_SIGNER_INFO` 引用解引用；按值
    // read_unaligned 复制一份再读字段。结构体里的指针指向 `raw` 内部，所以 `raw` 必须活到
    // Issuer / SerialNumber 用完为止——它就在下面两行之后才失效，满足这个前提。
    let signer = unsafe { std::ptr::read_unaligned(raw.as_ptr() as *const CMSG_SIGNER_INFO) };
    // SAFETY: 只填 issuer + 序列号，其余字段仅作为 CertFindCertificateInStore 的容器、不被读取。
    let mut wanted: CERT_INFO = unsafe { std::mem::zeroed() };
    wanted.Issuer = signer.Issuer;
    wanted.SerialNumber = signer.SerialNumber;
    let cert = unsafe {
        CertFindCertificateInStore(
            store,
            X509_ASN_ENCODING | PKCS_7_ASN_ENCODING,
            0,
            CERT_FIND_SUBJECT_CERT,
            Some((&wanted as *const CERT_INFO).cast()),
            None,
        )
    };
    if cert.is_null() {
        return None;
    }
    let identity = unsafe { identity_of_cert(cert) };
    let _ = unsafe { CertFreeCertificateContext(Some(cert)) };
    identity
}

/// 取一张证书的主体显示名和 SHA-1 指纹。
unsafe fn identity_of_cert(cert: *const CERT_CONTEXT) -> Option<Signer> {
    let length = unsafe { CertGetNameStringW(cert, CERT_NAME_SIMPLE_DISPLAY_TYPE, 0, None, None) };
    if length <= 1 {
        return None;
    }
    let mut buffer = vec![0u16; length as usize];
    let written = unsafe {
        CertGetNameStringW(cert, CERT_NAME_SIMPLE_DISPLAY_TYPE, 0, None, Some(&mut buffer))
    };
    if written <= 1 {
        return None;
    }
    let publisher = String::from_utf16_lossy(&buffer[..written as usize - 1]);

    let mut size = 0u32;
    // SAFETY: 同样是先问长度再取内容；CERT_SHA1_HASH_PROP_ID 返回 20 字节摘要。
    unsafe { CertGetCertificateContextProperty(cert, CERT_SHA1_HASH_PROP_ID, None, &mut size) }.ok()?;
    if size == 0 {
        return None;
    }
    let mut digest = vec![0u8; size as usize];
    unsafe {
        CertGetCertificateContextProperty(
            cert,
            CERT_SHA1_HASH_PROP_ID,
            Some(digest.as_mut_ptr().cast()),
            &mut size,
        )
    }
    .ok()?;
    let thumbprint: String = digest.iter().map(|byte| format!("{byte:02X}")).collect();
    Some(Signer { publisher, thumbprint })
}

/// 拉起前的完整校验：结构对，并且签名有效、证书身份在已知名单里。
fn trusted_launcher(exe: &str) -> bool {
    looks_like_doubao(exe)
        && signer_identity(Path::new(exe))
            .is_some_and(|signer| signer_is_known(&signer.publisher, &signer.thumbprint))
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
                if matched.is_some() { "" } else { " reopened window" }
            );
            if !focused {
                eprintln!("doubao-sessions: focus requested but another window kept the foreground");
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
    if !trusted_launcher(&launcher.to_string_lossy()) {
        // 可能的原因有三个：文件被换掉了、签名主体/指纹不认识、或者本机缺中间证书导致离线验不过。
        // 都说清楚，用户才知道该手动打开还是该报问题。
        return Err(
            "记下的豆包路径没通过签名校验（文件不在、不是豆包签的，或本机证书链不全），请手动打开豆包"
                .into(),
        );
    }
    // 启动器按自己的目录找 app 子目录和配置，工作目录必须是它所在的 Application 目录。
    std::process::Command::new(&launcher)
        .current_dir(launcher.parent().unwrap_or(Path::new(".")))
        .spawn()
        .map_err(|error| format!("启动豆包失败：{error}"))?;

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
        eprintln!("doubao-sessions: neither launched nor woken, no window appeared");
        return Ok(json!(true));
    };

    // 窗口出来了，再等它把第一帧画完，然后只做一次温和聚焦。
    std::thread::sleep(settle);
    let focused = unsafe { reveal_window(HWND(hwnd as *mut _)) };
    eprintln!(
        "doubao-sessions: window is up and {}",
        if focused { "focused" } else { "left the foreground alone" }
    );
    Ok(json!(true))
}

#[cfg(test)]
mod tests;
