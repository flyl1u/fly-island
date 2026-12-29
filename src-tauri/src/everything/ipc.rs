//! Everything 1.4 "IPC2" Unicode client (voidtools), used by the Disk
//! Management search box.
//!
//! Everything is a local program: its search index is exposed through a hidden
//! taskbar-notification window. We send it a `WM_COPYDATA` query and receive the
//! result list as another `WM_COPYDATA` sent to a hidden window we own. The
//! protocol constants and struct layouts come from voidtools' `everything_ipc.h`.
//! No network, no HTTP/ETP server and no extra `es.exe` download is required.
//!
//! IPC2 (`EVERYTHING_IPC_COPYDATA_QUERY2W`) is used instead of the older IPC1
//! because it can sort by date-modified descending *inside Everything's index*
//! and return the file size and FILETIME alongside the path in one round trip.

use super::EverythingHit;
use crate::win32::everything_ipc::{self, REPLY_MESSAGE};
use windows::Win32::Foundation::HWND;

/// `EVERYTHING_IPC_FOLDER`: the item is a folder.
const ITEM_FOLDER: u32 = 0x0000_0001;
/// `EVERYTHING_IPC_SORT_DATE_MODIFIED_DESCENDING`.
const SORT_DATE_MODIFIED_DESCENDING: u32 = 14;
/// `EVERYTHING_IPC_QUERY2_REQUEST_*` bits we ask for.
const REQUEST_NAME: u32 = 0x0000_0001;
const REQUEST_PATH: u32 = 0x0000_0002;
const REQUEST_FULL_PATH_AND_NAME: u32 = 0x0000_0004;
const REQUEST_EXTENSION: u32 = 0x0000_0008;
const REQUEST_SIZE: u32 = 0x0000_0010;
const REQUEST_DATE_CREATED: u32 = 0x0000_0020;
const REQUEST_DATE_MODIFIED: u32 = 0x0000_0040;
const REQUEST_DATE_ACCESSED: u32 = 0x0000_0080;
const REQUEST_FLAGS: u32 = REQUEST_NAME | REQUEST_PATH | REQUEST_SIZE | REQUEST_DATE_MODIFIED;
const QUERY2_HEADER: usize = 28; // 7 DWORDs
const LIST2_HEADER: usize = 20; // 5 DWORDs
const ITEM2_SIZE: usize = 8; // flags + data_offset
/// 100 ns intervals between 1601-01-01 (FILETIME) and 1970-01-01.
const FILETIME_UNIX_EPOCH_100NS: i64 = 116_444_736_000_000_000;

pub(crate) const MAX_QUERY_CHARS: usize = 255;
pub(crate) const MAX_RESULTS: u32 = 100;

/// `EVERYTHING_IPC_QUERY2` (pack 1): seven DWORDs then a NUL-terminated UTF-16
/// string. `sort_type` makes Everything sort its whole index by newest first.
pub(crate) fn build_query(reply: HWND, text: &str, max_results: u32) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(QUERY2_HEADER + (text.len() + 1) * 2);
    bytes.extend_from_slice(&(reply.0 as usize as u32).to_le_bytes());
    bytes.extend_from_slice(&(REPLY_MESSAGE as u32).to_le_bytes());
    bytes.extend_from_slice(&0u32.to_le_bytes()); // search_flags: filename matching
    bytes.extend_from_slice(&0u32.to_le_bytes()); // offset
    bytes.extend_from_slice(&max_results.to_le_bytes());
    bytes.extend_from_slice(&REQUEST_FLAGS.to_le_bytes());
    bytes.extend_from_slice(&SORT_DATE_MODIFIED_DESCENDING.to_le_bytes());
    for unit in text.encode_utf16() {
        bytes.extend_from_slice(&unit.to_le_bytes());
    }
    bytes.extend_from_slice(&0u16.to_le_bytes());
    bytes
}

fn dword(bytes: &[u8], offset: usize) -> Option<u32> {
    bytes
        .get(offset..offset.checked_add(4)?)
        .and_then(|slice| <[u8; 4]>::try_from(slice).ok())
        .map(u32::from_le_bytes)
}

/// Reads the IPC2 string form: DWORD character count, UTF-16 text, NUL.
/// Returns the text and the offset just after the terminator.
fn sized_wide_at(bytes: &[u8], offset: usize) -> Option<(String, usize)> {
    let length = dword(bytes, offset)? as usize;
    let start = offset.checked_add(4)?;
    let end = start.checked_add(length.checked_mul(2)?)?;
    let after = end.checked_add(2)?;
    if length > 32_767 || after > bytes.len() || bytes[end..after] != [0, 0] {
        return None;
    }
    let mut units = Vec::with_capacity(length);
    for index in 0..length {
        let at = start + index * 2;
        units.push(u16::from_le_bytes([bytes[at], bytes[at + 1]]));
    }
    String::from_utf16(&units).ok().map(|text| (text, after))
}

fn fixed_u64(bytes: &[u8], offset: usize) -> Option<u64> {
    Some(u64::from_le_bytes(bytes.get(offset..offset.checked_add(8)?)?.try_into().ok()?))
}

fn filetime_to_unix_ms(filetime: u64) -> i64 {
    if filetime == 0 {
        return 0;
    }
    let hundreds_ns = i64::try_from(filetime).unwrap_or(i64::MAX);
    (hundreds_ns / 10_000 - FILETIME_UNIX_EPOCH_100NS / 10_000).max(0)
}

/// Walks one item's data block in the documented `EVERYTHING_IPC_ITEM2` order.
/// Unknown requested bits are skipped so a newer Everything cannot desynchronise
/// the reader: each item has its own `data_offset`.
fn read_item_data(bytes: &[u8], offset: usize, flags: u32) -> Option<(String, String, u64, i64)> {
    let mut at = offset;
    let mut name = String::new();
    let mut path = String::new();
    let mut size = 0u64;
    let mut modified_ms = 0i64;
    // String fields are DWORD-length prefixed; fixed fields are little endian.
    for bit in [REQUEST_NAME, REQUEST_PATH, REQUEST_FULL_PATH_AND_NAME] {
        if flags & bit != 0 {
            let (text, next) = sized_wide_at(bytes, at)?;
            if bit == REQUEST_NAME {
                name = text;
            } else if bit == REQUEST_PATH {
                path = text;
            }
            at = next;
        }
    }
    if flags & REQUEST_SIZE != 0 {
        size = fixed_u64(bytes, at)?;
        at += 8;
    }
    if flags & REQUEST_EXTENSION != 0 {
        let (_, next) = sized_wide_at(bytes, at)?;
        at = next;
    }
    for bit in [REQUEST_DATE_CREATED, REQUEST_DATE_MODIFIED, REQUEST_DATE_ACCESSED] {
        if flags & bit != 0 {
            let value = fixed_u64(bytes, at)?;
            if bit == REQUEST_DATE_MODIFIED {
                modified_ms = filetime_to_unix_ms(value);
            }
            at += 8;
        }
    }
    Some((name, path, size, modified_ms))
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

/// Parses `EVERYTHING_IPC_LIST2W`; every offset/length is bounds-checked so a
/// malformed reply can never make us read outside the copied buffer. Results are
/// stable-sorted newest first (Everything already sorted its whole index).
pub(crate) fn parse_list(bytes: &[u8], limit: usize) -> (u32, Vec<EverythingHit>) {
    if bytes.len() < LIST2_HEADER {
        return (0, Vec::new());
    }
    let total = dword(bytes, 0).unwrap_or(0);
    let count = dword(bytes, 4).unwrap_or(0) as usize;
    let flags = dword(bytes, 12).unwrap_or(0);
    if flags & REQUEST_NAME == 0 || flags & REQUEST_PATH == 0 {
        return (total, Vec::new());
    }
    let mut hits = Vec::new();
    for index in 0..count.min(limit) {
        let item = LIST2_HEADER + index * ITEM2_SIZE;
        let (Some(item_flags), Some(data_offset)) = (dword(bytes, item), dword(bytes, item + 4))
        else {
            break;
        };
        let Some((name, path, size, modified_ms)) =
            read_item_data(bytes, data_offset as usize, flags)
        else {
            continue;
        };
        if !crate::external_storage::entries::valid_name(&name) {
            continue;
        }
        let path = full_path(&path, &name);
        if super::absolute_path(&path).is_err() {
            continue;
        }
        hits.push(EverythingHit {
            path,
            name,
            is_dir: item_flags & ITEM_FOLDER != 0,
            size: if item_flags & ITEM_FOLDER != 0 { 0 } else { size },
            modified_ms,
        });
    }
    // Missing metadata stays unknown. A reply must never initiate filesystem
    // access (for example to an offline share) just to render a result.
    use std::cmp::Reverse;
    hits.sort_by_key(|hit| Reverse(hit.modified_ms));
    (total, hits)
}

/// Queries the running Everything instance. Returns the total hit count and up
/// to `max_results` full paths, newest modified first.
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

    let reply = everything_ipc::query(|window| build_query(window, text, limit))?;
    Ok(parse_list(&reply, limit as usize))
}
