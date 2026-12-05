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
//!   插件会验一次 Authenticode 签名（`WinVerifyTrust`，不联网、不查吊销），再核对签名证书的指纹
//!   （或主体全名精确匹配），都过了才启动，否则报错让人手动打开。

use fly_island_plugin_sdk::{json, run, session, Value};
use std::{
    collections::HashMap,
    ffi::c_void,
    mem::size_of,
    os::windows::ffi::OsStrExt,
    path::Path,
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
                WINTRUST_DATA_0, WINTRUST_FILE_INFO, WTD_CHOICE_FILE, WTD_REVOKE_NONE,
                WTD_SAFER_FLAG, WTD_STATEACTION_CLOSE, WTD_STATEACTION_VERIFY,
                WTD_UICONTEXT_EXECUTE, WTD_UI_NONE,
            },
        },
        System::{
            Diagnostics::ToolHelp::{
                CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
                TH32CS_SNAPPROCESS,
            },
            Threading::{
                AttachThreadInput, GetCurrentThreadId, OpenProcess, QueryFullProcessImageNameW,
                PROCESS_NAME_FORMAT, PROCESS_QUERY_LIMITED_INFORMATION,
            },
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

struct Seen {
    hwnd: isize,
    title: String,
    exe: String,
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
                search.found.push(Seen { hwnd: hwnd.0 as isize, title: conversation, exe });
            }
        }
        true.into()
    }
    let mut search = Search { found: Vec::new(), images: process_images() };
    // SAFETY: visit 只在本调用期间被枚举器调用，Search 活到 EnumWindows 返回。
    let _ = unsafe { EnumWindows(Some(visit), LPARAM((&mut search as *mut Search) as isize)) };
    search.found
}

/// 选哪个窗口代表豆包。正常只有一个；真有多个时优先前台那个，其次句柄最小的那个，
/// 这样同一组窗口每次算出来的结果完全一样，卡片不会在两行之间来回跳。
fn best_window(windows: &[Seen], foreground: isize) -> Option<&Seen> {
    windows
        .iter()
        .find(|window| window.hwnd == foreground)
        .or_else(|| windows.iter().min_by_key(|window| window.hwnd))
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

/// 把这次扫描到的窗口并进跟踪表。身份只看 `SESSION_ID`，所以这里没有任何"按标题认领"的猜测：
/// 窗口没了就把句柄置空（卡片转成已结束），窗口回来还是同一张卡。
///
/// 跟踪表就是"卡片数据"本身（一张卡一条），关掉插件开关时只停发布、不动它，重新打开还能接上。
fn sync(tracked: &mut Vec<Tracked>, windows: &[Seen], foreground: isize, now: i64) {
    let Some(window) = best_window(windows, foreground) else {
        // 一个豆包窗口都没有了（进程真的退出）：别让卡片继续指着已经销毁的句柄，转成"已结束"。
        // 注意能走到这里只代表"窗口不存在"，最小化 / 收进托盘不算。
        for entry in tracked.iter_mut() {
            entry.hwnd = None;
        }
        return;
    };

    match tracked.iter_mut().find(|entry| entry.id == SESSION_ID) {
        // 换对话改标题、重启换句柄：同一个应用还是同一张卡，只更新展示数据和句柄。
        Some(entry) => {
            entry.hwnd = Some(window.hwnd);
            entry.title = window.title.clone();
            // 这次读不到路径（受保护进程之类）时别把上次记下的路径冲掉，否则窗口关掉后就
            // 没法自动拉起了。
            if !window.exe.is_empty() {
                entry.exe = window.exe.clone();
            }
            entry.last_seen = now;
            if window.hwnd == foreground {
                entry.last_active = now;
            }
        }
        None => tracked.push(Tracked {
            id: SESSION_ID.to_string(),
            hwnd: Some(window.hwnd),
            title: window.title.clone(),
            exe: window.exe.clone(),
            last_seen: now,
            last_active: now,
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

    Ok(json!({"quota": [], "sessions": sessions, "notifications": []}))
}

/// Windows 只让前台窗口把前台交出去，借前台线程的输入队列再还回去。返回最后是否真的拿到了前台，
/// 拿不到通常是系统的前台锁定（用户正在别的窗口输入），不是权限问题。
unsafe fn focus_window(hwnd: HWND) -> bool {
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
    let focused = unsafe { GetForegroundWindow() }.0 == hwnd.0;
    if attached {
        let _ = unsafe { AttachThreadInput(other, current, false) };
    }
    focused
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

/// `WinVerifyTrust` 只做本地校验：不联网、不查吊销（`WTD_REVOKE_NONE`），所以插件仍然不联网。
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
        dwProvFlags: WTD_SAFER_FLAG,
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
    // SAFETY: raw 由上面的调用按 CMSG_SIGNER_INFO 布局填满。
    let signer = unsafe { &*(raw.as_ptr() as *const CMSG_SIGNER_INFO) };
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
    let fallback = best_window(&windows, 0).map(|window| window.hwnd);
    if let Some(hwnd) = matched.or(fallback) {
        let focused = unsafe { focus_window(HWND(hwnd as *mut _)) };
        // 不打日志里的会话标题：标题就是用户在豆包里聊的东西，不该落到磁盘上。
        eprintln!(
            "doubao-sessions: focused{}",
            if matched.is_some() { "" } else { " reopened window" }
        );
        if !focused {
            eprintln!("doubao-sessions: focus requested but another window kept the foreground");
        }
        return Ok(json!(true));
    }

    // 豆包已经被关掉：按记录的路径重新启动，等窗口出现再带到前台。
    if exe.is_empty() {
        return Err("读不到豆包的可执行文件路径，无法自动启动".into());
    }
    if !trusted_launcher(&exe) {
        return Err("记下的豆包路径校验没通过（文件不在，或签名不是豆包的），请手动打开豆包".into());
    }
    std::process::Command::new(&exe)
        .spawn()
        .map_err(|error| format!("启动豆包失败：{error}"))?;
    let deadline = std::time::Instant::now() + LAUNCH_WAIT;
    while std::time::Instant::now() < deadline {
        std::thread::sleep(LAUNCH_POLL);
        if let Some(hwnd) = best_window(&scan(), 0).map(|window| window.hwnd) {
            let _ = unsafe { focus_window(HWND(hwnd as *mut _)) };
            eprintln!("doubao-sessions: launched and focused");
            return Ok(json!(true));
        }
    }
    eprintln!("doubao-sessions: launched but no window appeared");
    Ok(json!(true))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 几个用例要动全局的 `TRACKED`，测试默认并行跑，串行一下免得互相清掉对方的条目。
    static TRACKED_GUARD: Mutex<()> = Mutex::new(());

    fn lock_tracked() -> std::sync::MutexGuard<'static, ()> {
        TRACKED_GUARD.lock().unwrap_or_else(PoisonError::into_inner)
    }

    #[test]
    fn titles_lose_the_app_suffix_in_both_languages() {
        assert_eq!(conversation_title("下载GitHub仓库 - 豆包").as_deref(), Some("下载GitHub仓库"));
        assert_eq!(conversation_title("Fix the build - Doubao").as_deref(), Some("Fix the build"));
        assert_eq!(conversation_title("豆包"), None);
        assert_eq!(conversation_title(" - 豆包"), None);
        assert_eq!(conversation_title("什么都没开"), None);
    }

    fn seen(hwnd: isize, title: &str, exe: &str) -> Seen {
        Seen { hwnd, title: title.into(), exe: exe.into() }
    }

    #[test]
    fn one_card_survives_a_renamed_conversation_and_a_new_window() {
        let now = 1_000;
        let mut tracked = Vec::new();
        sync(&mut tracked, &[seen(11, "下载GitHub仓库", "C:\\Doubao\\Doubao.exe")], 11, now);
        assert_eq!(tracked.len(), 1);
        let id = tracked[0].id.clone();
        assert_eq!(id, SESSION_ID);

        // 同一个窗口换了对话：卡片还是那一张，只改标题。
        sync(&mut tracked, &[seen(11, "插件开发", "C:\\Doubao\\Doubao.exe")], 0, now + 1);
        assert_eq!(tracked.len(), 1);
        assert_eq!(tracked[0].id, id);
        assert_eq!(tracked[0].title, "插件开发");
        assert_eq!(tracked[0].hwnd, Some(11));

        // 豆包重启：句柄换了、标题也换了，仍然接回同一张卡，不留"已结束"的幽灵卡。
        sync(&mut tracked, &[seen(77, "主对话", "C:\\Doubao\\Doubao.exe")], 77, now + 2);
        assert_eq!(tracked.len(), 1);
        assert_eq!(tracked[0].id, id);
        assert_eq!(tracked[0].hwnd, Some(77));
        assert_eq!(tracked[0].title, "主对话");
        assert_eq!(tracked[0].last_seen, now + 2);
    }

    #[test]
    fn a_vanished_window_marks_the_card_completed_instead_of_keeping_a_dead_handle() {
        let mut tracked = Vec::new();
        sync(&mut tracked, &[seen(11, "插件开发", "C:\\Doubao\\Doubao.exe")], 11, 1_000);
        sync(&mut tracked, &[], 0, 2_000);
        assert_eq!(tracked[0].hwnd, None);
        assert_eq!(tracked[0].last_seen, 1_000);
        assert_eq!(tracked[0].last_active, 1_000);
    }

    #[test]
    fn a_window_without_a_readable_path_still_gets_a_card() {
        // 管理员权限的豆包、或进程正在退出时可能读不到路径：只要还能确认是豆包，
        // 卡片照常出现，只是拉起会报错。
        let mut tracked = Vec::new();
        sync(&mut tracked, &[seen(11, "插件开发", "")], 11, 1_000);
        assert_eq!(tracked.len(), 1);
        assert_eq!(tracked[0].exe, "");
        assert_eq!(tracked[0].hwnd, Some(11));
    }

    #[test]
    fn a_known_launch_path_survives_a_scan_that_cannot_read_it() {
        // 先正常读到路径，之后某次扫描只认出了映像名（路径读不到）：不能把记下的路径清空，
        // 否则窗口关掉后就再也拉不起来。
        let mut tracked = Vec::new();
        sync(&mut tracked, &[seen(11, "插件开发", "C:\\D\\Doubao.exe")], 11, 1_000);
        sync(&mut tracked, &[seen(11, "插件开发", "")], 11, 2_000);
        assert_eq!(tracked[0].exe, "C:\\D\\Doubao.exe");
        assert_eq!(tracked[0].hwnd, Some(11));
    }

    #[test]
    fn an_unidentifiable_window_is_not_treated_as_doubao() {
        let path = Some("C:\\D\\Doubao.exe".to_string());
        // 路径优先：拿到完整路径就直接用。
        assert_eq!(owner_verdict(path.clone(), None), path);
        assert_eq!(owner_verdict(path.clone(), Some("chrome.exe".into())), path);
        // 路径拿不到，但映像名确认是豆包：认，只是没有路径。
        assert_eq!(owner_verdict(None, Some("Doubao.exe".into())), Some(String::new()));
        assert_eq!(owner_verdict(None, Some("DOUBAO.EXE".into())), Some(String::new()));
        // 映像名是别的程序，或者两条都查不到：跳过，不能把它的标题当豆包会话。
        assert_eq!(owner_verdict(None, Some("chrome.exe".into())), None);
        assert_eq!(owner_verdict(None, None), None);
    }

    #[test]
    fn the_window_choice_is_deterministic() {
        // 没有前台窗口时按句柄取最小，和枚举顺序无关：同一组窗口每次算出来都是同一个。
        let forward = [seen(90, "甲", "C:\\D\\Doubao.exe"), seen(20, "乙", "C:\\D\\Doubao.exe")];
        let backward = [seen(20, "乙", "C:\\D\\Doubao.exe"), seen(90, "甲", "C:\\D\\Doubao.exe")];
        let mut first = Vec::new();
        sync(&mut first, &forward, 0, 1_000);
        let mut second = Vec::new();
        sync(&mut second, &backward, 0, 1_000);
        assert_eq!(first[0].hwnd, Some(20));
        assert_eq!(second[0].hwnd, Some(20));
        assert_eq!(first[0].title, second[0].title);
        // 前台窗口优先，用户正在看的那个对话说了算。
        let mut third = Vec::new();
        sync(&mut third, &backward, 90, 1_000);
        assert_eq!(third[0].hwnd, Some(90));
    }

    #[test]
    fn a_recorded_launch_path_is_checked_before_use() {
        assert!(!looks_like_doubao(""));
        assert!(!looks_like_doubao("C:\\definitely\\not\\here\\Doubao.exe"));
        let dir = std::env::temp_dir().join(format!("fly-doubao-path-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let right = dir.join("Doubao.exe");
        let wrong = dir.join("notepad.exe");
        std::fs::write(&right, b"stub").unwrap();
        std::fs::write(&wrong, b"stub").unwrap();
        assert!(looks_like_doubao(right.to_str().unwrap()));
        // 路径被换成别的程序时名字就对不上。
        assert!(!looks_like_doubao(wrong.to_str().unwrap()));
        // 目录同名也不算。
        let folder = dir.join("Doubao.exe.d");
        std::fs::create_dir_all(&folder).unwrap();
        assert!(!looks_like_doubao(folder.to_str().unwrap()));
        // 光是名字对还不够：签名验不过的 exe 不能拿来启动。
        assert!(!trusted_launcher(right.to_str().unwrap()));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn only_a_known_signer_is_trusted() {
        const DOUBAO: &str = "5D37C15025DAF2656F152207714B7FA36753540A";
        // 本机实测：官方豆包的签名主体是这家公司，不是 ByteDance 字样。
        assert!(signer_is_known("北京春田知韵科技有限公司", ""));
        // 指纹命中就够，主体名怎么变都行（换证书、改显示名不影响）。
        assert!(signer_is_known("Some Other Name", DOUBAO));
        assert!(signer_is_known("", "5d37c15025daf2656f152207714b7fa36753540a"));
        // 只是名字里带这几个词，不能放行——这正是子串匹配的老问题。
        assert!(!signer_is_known("Beijing ByteDance Technology Co., Ltd.", ""));
        assert!(!signer_is_known("BYTEDANCE PTE. LTD.", ""));
        assert!(!signer_is_known("北京字节跳动科技有限公司", ""));
        assert!(!signer_is_known("北京春田知韵科技有限公司（伪造）", ""));
        assert!(!signer_is_known("Contoso Ltd.", ""));
        assert!(!signer_is_known("", ""));
        // 指纹必须整串相同，前缀或截断都不算。
        assert!(!signer_is_known("", "5D37C15025DAF2656F152207714B7FA3675354"));
        assert!(!signer_is_known("", "5D37C150"));
        // 签名验不过的普通 exe 不该被当成豆包启动器。
        let own = std::env::current_exe().unwrap();
        assert!(!trusted_launcher(own.to_string_lossy().as_ref()));
    }

    #[test]
    #[ignore = "needs a locally installed Doubao desktop app"]
    fn the_installed_doubao_is_signed_by_a_known_signer() {
        let base = std::env::var("LOCALAPPDATA").unwrap();
        let exe = format!("{base}\\Doubao\\Application\\app\\Doubao.exe");
        assert!(looks_like_doubao(&exe), "本机没找到豆包：{exe}");
        let signer = signer_identity(Path::new(&exe)).expect("豆包的可执行文件应该带有效签名");
        eprintln!("doubao publisher = {}", signer.publisher);
        eprintln!("doubao thumbprint = {}", signer.thumbprint);
        assert!(
            signer_is_known(&signer.publisher, &signer.thumbprint),
            "签名主体 {} / 指纹 {} 都不在名单里",
            signer.publisher,
            signer.thumbprint
        );
        assert!(trusted_launcher(&exe));
    }

    #[test]
    fn ids_may_arrive_namespaced_or_bare() {
        assert_eq!(action_session_id("focus:doubao"), "doubao");
        assert_eq!(action_session_id("doubao-sessions/focus:doubao"), "doubao");
        assert_eq!(action_session_id("doubao"), "doubao");
    }

    #[test]
    fn an_unknown_action_target_is_an_error_not_a_guess() {
        let _guard = lock_tracked();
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
    fn a_disabled_plugin_stops_publishing_but_keeps_its_tracking() {
        let _guard = lock_tracked();
        let now = fly_island_plugin_sdk::now();
        {
            let mut tracked = TRACKED.lock().unwrap_or_else(PoisonError::into_inner);
            tracked.clear();
            tracked.push(Tracked {
                id: "ds-kept".into(),
                hwnd: Some(1),
                title: "关掉开关前的对话".into(),
                exe: "Doubao.exe".into(),
                last_seen: now,
                last_active: now,
            });
        }
        let snapshot = poll(&json!({"enabled": false})).unwrap();
        assert_eq!(snapshot["sessions"].as_array().map(Vec::len), Some(0));
        assert!(action("focus:ds-kept", &json!({"enabled": false})).is_err());
        // 反过来：关掉开关只停发布，跟踪状态要留着，重新打开时正在运行的豆包还能接回这张卡。
        let kept = TRACKED
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .iter()
            .any(|entry| entry.id == "ds-kept");
        assert!(kept, "关掉开关不该把跟踪状态一起丢掉");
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
        let _guard = lock_tracked();
        // 窗口已经重建，所以这里直接检查保留策略的边界：刚消失的留着，超时的丢掉。
        let now = fly_island_plugin_sdk::now();
        let keep_ms = keep_minutes(&json!({"keep": "5"})) * 60_000;
        let mut tracked = TRACKED.lock().unwrap_or_else(PoisonError::into_inner);
        tracked.clear();
        for (id, title, last_seen) in [
            ("ds-recent", "刚关掉的对话", now - 1_000),
            ("ds-stale", "六分钟前关掉的对话", now - keep_ms - 1_000),
        ] {
            tracked.push(Tracked {
                id: id.into(),
                hwnd: None,
                title: title.into(),
                exe: "Doubao.exe".into(),
                last_seen,
                last_active: last_seen,
            });
        }
        tracked.retain(|entry| now - entry.last_seen < keep_ms);
        let stale_gone = tracked.iter().all(|entry| entry.id != "ds-stale");
        let recent_kept = tracked.iter().any(|entry| entry.id == "ds-recent");
        assert!(stale_gone, "超时的条目应该被清掉");
        assert!(recent_kept, "刚关掉的条目应该留着");
    }
}