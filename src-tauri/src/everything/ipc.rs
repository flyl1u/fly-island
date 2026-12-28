//! Everything 1.4 "IPC1" Unicode client (voidtools), used by the Disk
//! Management search box.
//!
//! Everything is a local program: its search index is exposed through a hidden
//! taskbar-notification window. We send it a `WM_COPYDATA` query and receive the
//! result list as another `WM_COPYDATA` sent to a hidden window we own. The
//! protocol constants and struct layouts come from voidtools' `everything_ipc.h`.
//! No network, no HTTP/ETP server and no extra `es.exe` download is required.

use std::{
    ffi::c_void,
    iter::once,
    sync::{Mutex, OnceLock},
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
use super::EverythingHit;

/// Everything's IPC window class.
const IPC_WINDOW_CLASS: &str = "EVERYTHING_TASKBAR_NOTIFICATION";
/// Our own hidden reply window class (registered once per process).
const REPLY_CLASS: &str = "Fly IslandEverythingReply";
/// `EVERYTHING_IPC_COPYDATAQUERYW`: ask for Unicode results.
const COPYDATA_QUERY_W: usize = 2;
/// Value Everything echoes in `COPYDATASTRUCT.dwData` when results arrive.
const REPLY_MESSAGE: usize = 0;
/// `EVERYTHING_IPC_FOLDER`: the item is a folder.
const ITEM_FOLDER: u32 = 0x0000_0001;
const LIST_HEADER: usize = 28; // 7 DWORDs
const ITEM_SIZE: usize = 12; // flags + two string offsets
const QUERY_TIMEOUT_MS: u32 = 2_000;
const REPLY_TIMEOUT: Duration = Duration::from_millis(2_000);
const MAX_STRING_UNITS: usize = 8_192;

pub(crate) const MAX_QUERY_CHARS: usize = 255;
pub(crate) const MAX_RESULTS: u32 = 100;

/// Everything only processes one query per window; serialise our own callers.
static QUERY_LOCK: Mutex<()> = Mutex::new(());
/// Bytes copied out of the reply `WM_COPYDATA` by the window procedure.
static REPLY: Mutex<Vec<u8>> = Mutex::new(Vec::new());
static CLASS_INIT: OnceLock<Result<(), String>> = OnceLock::new();

struct ReplyMessages;

impl WindowMessages for ReplyMessages {
    fn handle(_: HWND, message: u32, _: WPARAM, lparam: LPARAM) -> Option<LRESULT> {
        if message != WM_COPYDATA {
            return None;
        }
        // SAFETY: WM_COPYDATA always carries a valid COPYDATASTRUCT in lparam.
        let cds = unsafe { &*(lparam.0 as *const COPYDATASTRUCT) };
        if cds.dwData != REPLY_MESSAGE || cds.lpData.is_null() || cds.cbData == 0 {
            return None;
        }
        // SAFETY: lpData points at cbData readable bytes owned by Everything for
        // the duration of this synchronous sent message; we copy before returning.
        let bytes = unsafe { std::slice::from_raw_parts(cds.lpData.cast::<u8>(), cds.cbData as usize) };
        if let Ok(mut reply) = REPLY.lock() {
            *reply = bytes.to_vec();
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

/// `EVERYTHING_IPC_QUERYW` (pack 1): five DWORDs then a NUL-terminated UTF-16 string.
pub(crate) fn build_query(reply: HWND, text: &str, max_results: u32) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(20 + (text.len() + 1) * 2);
    bytes.extend_from_slice(&(reply.0 as usize as u32).to_le_bytes());
    bytes.extend_from_slice(&(REPLY_MESSAGE as u32).to_le_bytes());
    bytes.extend_from_slice(&0u32.to_le_bytes()); // search_flags: filename matching
    bytes.extend_from_slice(&0u32.to_le_bytes()); // offset
    bytes.extend_from_slice(&max_results.to_le_bytes());
    for unit in text.encode_utf16() {
        bytes.extend_from_slice(&unit.to_le_bytes());
    }
    bytes.extend_from_slice(&0u16.to_le_bytes());
    bytes
}

fn dword(bytes: &[u8], offset: usize) -> Option<u32> {
    bytes
        .get(offset..offset + 4)
        .and_then(|slice| <[u8; 4]>::try_from(slice).ok())
        .map(u32::from_le_bytes)
}

/// Reads a NUL-terminated UTF-16 string at `offset` from the list start.
fn wide_at(bytes: &[u8], offset: usize) -> Option<String> {
    if offset >= bytes.len() || !offset.is_multiple_of(2) {
        return None;
    }
    let mut units = Vec::new();
    let mut at = offset;
    while at + 2 <= bytes.len() {
        let unit = u16::from_le_bytes([bytes[at], bytes[at + 1]]);
        if unit == 0 {
            return String::from_utf16(&units).ok();
        }
        if units.len() >= MAX_STRING_UNITS {
            return None;
        }
        units.push(unit);
        at += 2;
    }
    None
}

fn full_path(path: &str, name: &str) -> String {
    if path.is_empty() {
        return name.to_string();
    }
    if path.ends_with('\\') || path.ends_with('/') {
        format!("{path}{name}")
    } else {
        format!("{path}\\{name}")
    }
}

/// Parses `EVERYTHING_IPC_LISTW`; every offset is bounds-checked so a malformed
/// reply can never make us read outside the copied buffer.
pub(crate) fn parse_list(bytes: &[u8], limit: usize) -> (u32, Vec<EverythingHit>) {
    let Some(header) = bytes.get(..LIST_HEADER) else {
        return (0, Vec::new());
    };
    let total = u32::from_le_bytes(header[8..12].try_into().unwrap_or([0; 4]));
    let count = dword(bytes, 20).unwrap_or(0) as usize;
    let mut hits = Vec::new();
    for index in 0..count.min(limit) {
        let item = LIST_HEADER + index * ITEM_SIZE;
        let Some(flags) = dword(bytes, item) else { break };
        let Some(name_offset) = dword(bytes, item + 4) else { break };
        let Some(path_offset) = dword(bytes, item + 8) else { break };
        let (Some(name), Some(path)) = (
            wide_at(bytes, name_offset as usize),
            wide_at(bytes, path_offset as usize),
        ) else {
            continue;
        };
        if name.is_empty() {
            continue;
        }
        hits.push(EverythingHit {
            path: full_path(&path, &name),
            name,
            is_dir: flags & ITEM_FOLDER != 0,
        });
    }
    (total, hits)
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

/// Queries the running Everything instance. Returns the total hit count and up
/// to `max_results` full paths.
pub(crate) fn search(query: &str, max_results: u32) -> Result<(u32, Vec<EverythingHit>), String> {
    let text = query.trim();
    if text.is_empty() {
        return Ok((0, Vec::new()));
    }
    if text.chars().count() > MAX_QUERY_CHARS {
        return Err("The search text is too long".to_string());
    }
    if text.chars().any(char::is_control) {
        return Err("The search text contains control characters".to_string());
    }
    let limit = max_results.clamp(1, MAX_RESULTS);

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
    let instance = module_instance()
        .map_err(|error| format!("Cannot find the application module: {error}"))?;
    ensure_class(instance)?;
    let window = create_tool_popup_window(instance, REPLY_CLASS, "")
        .map_err(|error| format!("Cannot create the Everything reply window: {error}"))?;

    let bytes = build_query(window, text, limit);
    let cds = COPYDATASTRUCT {
        dwData: COPYDATA_QUERY_W,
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
    let reply = wait_for_reply();
    let _ = destroy_window(window);
    drop(guard);

    if sent.0 == 0 {
        return Err("Everything did not answer the query (IPC may be disabled)".to_string());
    }
    if reply.is_empty() {
        return Err("Everything returned no result list".to_string());
    }
    Ok(parse_list(&reply, limit as usize))
}
