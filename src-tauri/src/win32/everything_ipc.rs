//! Everything IPC2 transport. Owns the temporary reply window and its message buffers.

use std::{
    ffi::c_void,
    iter::once,
    sync::{atomic::{AtomicU32, Ordering}, Mutex, OnceLock},
    time::{Duration, Instant},
};

use windows::{
    core::PCWSTR,
    Win32::{
        Foundation::{HINSTANCE, HWND, LPARAM, LRESULT, WPARAM},
        System::DataExchange::COPYDATASTRUCT,
        UI::WindowsAndMessaging::{
            FindWindowW, SendMessageTimeoutW, SMTO_ABORTIFHUNG, WM_COPYDATA,
        },
    },
};

use crate::win32::message_window::{
    create_tool_popup_window, destroy_window, dispatch_pending_messages, module_instance,
    register_class, WindowMessages,
};

/// Everything's IPC window class.
const IPC_WINDOW_CLASS: &str = "EVERYTHING_TASKBAR_NOTIFICATION";
/// Our own hidden reply window class (registered once per process).
const REPLY_CLASS: &str = "Fly IslandEverythingReply";
/// `EVERYTHING_IPC_COPYDATA_QUERY2W`: Unicode query with sort and metadata.
const COPYDATA_QUERY2_W: usize = 18;
/// Value Everything echoes in `COPYDATASTRUCT.dwData` when results arrive.
static REPLY_MESSAGE: AtomicU32 = AtomicU32::new(0);
const QUERY_TIMEOUT_MS: u32 = 2_000;
const REPLY_TIMEOUT: Duration = Duration::from_millis(2_000);

// Even 100 full-length UTF-16 paths fit comfortably in this bound.
const MAX_REPLY_BYTES: u32 = 8 * 1024 * 1024;

/// Everything only processes one query per window; serialise our own callers.
static QUERY_LOCK: Mutex<()> = Mutex::new(());
/// Bytes copied out of the reply `WM_COPYDATA` by the window procedure.
static REPLY: Mutex<Vec<u8>> = Mutex::new(Vec::new());
static CLASS_INIT: OnceLock<Result<(), String>> = OnceLock::new();

struct ReplyMessages;

impl WindowMessages for ReplyMessages {
    fn handle(_: HWND, message: u32, _: WPARAM, lparam: LPARAM) -> Option<LRESULT> {
        if message != WM_COPYDATA || lparam.0 == 0 {
            return None;
        }
        // SAFETY: WM_COPYDATA always carries a valid COPYDATASTRUCT in lparam.
        let cds = unsafe { &*(lparam.0 as *const COPYDATASTRUCT) };
        let expected = REPLY_MESSAGE.load(Ordering::Acquire);
        if expected == 0 || cds.dwData != expected as usize || cds.lpData.is_null()
            || !(1..=MAX_REPLY_BYTES).contains(&cds.cbData)
        {
            return None;
        }
        // SAFETY: lpData points at cbData readable bytes owned by Everything for
        // the duration of this synchronous sent message; we copy before returning.
        let bytes = unsafe { std::slice::from_raw_parts(cds.lpData.cast::<u8>(), cds.cbData as usize) };
        if let Ok(mut reply) = REPLY.lock() {
            if reply.is_empty() { *reply = bytes.to_vec(); }
        }
        Some(LRESULT(1))
    }
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(once(0)).collect()
}

fn ensure_class(instance: HINSTANCE) -> Result<(), String> {
    CLASS_INIT
        .get_or_init(|| {
            register_class::<ReplyMessages>(instance, REPLY_CLASS)
                .map_err(|error| format!("Cannot register the Everything reply window: {error}"))
        })
        .clone()
}

fn wait_for_reply() -> Vec<u8> {
    let deadline = Instant::now() + REPLY_TIMEOUT;
    loop {
        if let Ok(reply) = REPLY.lock() {
            if !reply.is_empty() {
                return reply.clone();
            }
        }
        // Sent messages (Everything's reply) are dispatched while retrieving
        // messages; the reply is asynchronous, so pump until it arrives.
        dispatch_pending_messages();
        if Instant::now() >= deadline {
            return Vec::new();
        }
        std::thread::sleep(Duration::from_millis(10));
    }
}

pub(crate) fn query(build: impl FnOnce(HWND, u32) -> Vec<u8>) -> Result<Vec<u8>, String> {
    let guard = QUERY_LOCK
        .lock()
        .map_err(|_| "Everything query lock is unavailable".to_string())?;
    REPLY
        .lock()
        .map_err(|_| "Everything reply buffer is unavailable".to_string())?
        .clear();

    let class = wide(IPC_WINDOW_CLASS);
    // SAFETY: NUL-terminated class name, no window title needed.
    let Ok(everything) = (unsafe { FindWindowW(PCWSTR(class.as_ptr()), PCWSTR::null()) }) else {
        return Err("Everything is not running".to_string());
    };
    if everything.is_invalid() {
        return Err("Everything is not running".to_string());
    }
    // Do not send a query to an arbitrary class-name collision. A basename
    // and correlation nonce are not authentication: replies remain untrusted.
    let pid = super::process::window_process_id(everything);
    let image = super::process::image_path(pid).ok_or("Cannot verify the Everything process")?;
    let name = std::path::Path::new(&image).file_name().and_then(|s| s.to_str()).unwrap_or_default();
    if !["Everything.exe", "Everything64.exe", "Everything32.exe"].iter()
        .any(|allowed| name.eq_ignore_ascii_case(allowed))
    {
        return Err("The Everything window owner does not match".into());
    }
    let nonce = getrandom::u32().map_err(|e| e.to_string())?.max(1);
    let instance = module_instance()
        .map_err(|error| format!("Cannot find the application module: {error}"))?;
    ensure_class(instance)?;
    let window = create_tool_popup_window(instance, REPLY_CLASS, "")
        .map_err(|error| format!("Cannot create the Everything reply window: {error}"))?;

    let bytes = build(window, nonce);
    REPLY_MESSAGE.store(nonce, Ordering::Release);
    let cds = COPYDATASTRUCT {
        dwData: COPYDATA_QUERY2_W,
        cbData: bytes.len() as u32,
        lpData: bytes.as_ptr() as *mut c_void,
    };
    let mut ack: usize = 0;
    // SAFETY: cds and bytes outlive this synchronous call; wParam carries our
    // reply window handle as everything_ipc.h requires.
    let sent = unsafe {
        SendMessageTimeoutW(
            everything,
            WM_COPYDATA,
            WPARAM(window.0 as usize),
            LPARAM(&cds as *const COPYDATASTRUCT as isize),
            SMTO_ABORTIFHUNG,
            QUERY_TIMEOUT_MS,
            Some(&mut ack),
        )
    };
    let reply = if sent.0 == 0 { Vec::new() } else { wait_for_reply() };
    REPLY_MESSAGE.store(0, Ordering::Release);
    let _ = destroy_window(window);
    drop(guard);

    if sent.0 == 0 {
        return Err("Everything did not answer the query (IPC may be disabled)".to_string());
    }
    if reply.is_empty() {
        return Err("Everything returned no result list".to_string());
    }
    Ok(reply)
}
