//! Unit tests for the Everything IPC2 layout, sorting and the path guard.
//! Everything itself is not required: replies are built byte-for-byte.

use super::{absolute_path, ipc, EverythingHit};
use std::ffi::c_void;
use windows::Win32::Foundation::HWND;

const REQUEST_FLAGS: u32 = 0x0000_0001 | 0x0000_0002 | 0x0000_0010 | 0x0000_0040;
const SORT_TYPE: u32 = 14;

/// Builds an `EVERYTHING_IPC_LIST2W` reply with each item's data block appended
/// after the header and item array, exactly as Everything lays it out.
fn fake_list(entries: &[(u32, &str, &str, u64, u64)], total: u32, numitems: Option<u32>) -> Vec<u8> {
    let mut bytes = vec![0u8; 20 + 8 * entries.len()];
    bytes[0..4].copy_from_slice(&total.to_le_bytes());
    bytes[4..8].copy_from_slice(&numitems.unwrap_or(entries.len() as u32).to_le_bytes());
    bytes[12..16].copy_from_slice(&REQUEST_FLAGS.to_le_bytes());
    bytes[16..20].copy_from_slice(&SORT_TYPE.to_le_bytes());
    for (index, (flags, name, path, size, filetime)) in entries.iter().enumerate() {
        let data_offset = bytes.len() as u32;
        for text in [name, path] {
            let length = text.encode_utf16().count() as u32;
            bytes.extend_from_slice(&length.to_le_bytes());
            for unit in text.encode_utf16() {
                bytes.extend_from_slice(&unit.to_le_bytes());
            }
            bytes.extend_from_slice(&0u16.to_le_bytes());
        }
        bytes.extend_from_slice(&size.to_le_bytes());
        bytes.extend_from_slice(&filetime.to_le_bytes());
        let at = 20 + 8 * index;
        bytes[at..at + 4].copy_from_slice(&flags.to_le_bytes());
        bytes[at + 4..at + 8].copy_from_slice(&data_offset.to_le_bytes());
    }
    bytes
}

/// 2026-01-01T00:00:00Z expressed as a FILETIME (100 ns since 1601).
const FILETIME_2026: u64 = 134_116_992_000_000_000;
const UNIX_MS_2026: i64 = 1_767_225_600_000;

fn hit(path: &str, name: &str, is_dir: bool, size: u64, modified_ms: i64) -> EverythingHit {
    EverythingHit { path: path.to_string(), name: name.to_string(), is_dir, size, modified_ms }
}

#[test]
fn parses_metadata_and_returns_newest_modified_first() {
    let bytes = fake_list(
        &[
            (0, "old.pdf", "D:\\Work", 1_024, FILETIME_2026 - 10_000_000),
            (1, "审计", "D:\\Work\\底稿", 0, FILETIME_2026 + 20_000_000),
            (0, "new.pdf", "C:\\Program Files\\Everything", 2_048, FILETIME_2026),
        ],
        93_710,
        None,
    );
    let (total, hits) = ipc::parse_list(&bytes, 30);
    assert_eq!(total, 93_710);
    assert_eq!(hits.len(), 3);
    // Everything is asked to sort its index; we also stable-sort as a guard.
    assert_eq!(hits[0].name, "审计");
    assert_eq!(hits[0].path, "D:\\Work\\底稿\\审计");
    assert!(hits[0].is_dir);
    assert_eq!(hits[0].size, 0);
    assert_eq!(hits[0].modified_ms, UNIX_MS_2026 + 2_000);
    assert_eq!(hits[1], hit("C:\\Program Files\\Everything\\new.pdf", "new.pdf", false, 2_048, UNIX_MS_2026));
    assert_eq!(hits[2], hit("D:\\Work\\old.pdf", "old.pdf", false, 1_024, UNIX_MS_2026 - 1_000));
}

#[test]
fn root_paths_do_not_gain_a_second_separator() {
    let bytes = fake_list(&[(0, "pagefile.sys", "C:\\", 8, FILETIME_2026)], 1, None);
    let (_, hits) = ipc::parse_list(&bytes, 10);
    assert_eq!(hits[0].path, "C:\\pagefile.sys");
}

#[test]
fn malformed_replies_stay_bounds_checked() {
    assert_eq!(ipc::parse_list(&[], 10), (0, vec![]));
    assert_eq!(ipc::parse_list(&[0u8; 19], 10), (0, vec![]));
    // A lying numitems must not read past the buffer.
    let bytes = fake_list(&[(0, "a.txt", "C:\\", 8, FILETIME_2026)], 1, Some(50));
    assert_eq!(ipc::parse_list(&bytes, 100).1.len(), 1);
    // A data offset pointing outside the reply is skipped.
    let mut broken = fake_list(&[(0, "a.txt", "C:\\", 8, FILETIME_2026)], 1, None);
    broken[24..28].copy_from_slice(&u32::MAX.to_le_bytes());
    assert!(ipc::parse_list(&broken, 10).1.is_empty());
    // A lying string length is skipped instead of allocating wildly.
    let mut broken = fake_list(&[(0, "a.txt", "C:\\", 8, FILETIME_2026)], 1, None);
    broken[28..32].copy_from_slice(&u32::MAX.to_le_bytes());
    assert!(ipc::parse_list(&broken, 10).1.is_empty());
    // No name/path request flags -> no layout we can trust.
    let mut bytes = fake_list(&[(0, "a.txt", "C:\\", 8, FILETIME_2026)], 1, None);
    bytes[12..16].copy_from_slice(&0u32.to_le_bytes());
    assert!(ipc::parse_list(&bytes, 10).1.is_empty());
    // The caller's limit is respected even for a well-formed long reply.
    let many = fake_list(
        &[
            (0, "a", "C:\\", 1, FILETIME_2026 + 10_000_000),
            (0, "b", "C:\\", 2, FILETIME_2026),
            (0, "c", "C:\\", 3, FILETIME_2026 - 10_000_000),
        ],
        3,
        None,
    );
    assert_eq!(ipc::parse_list(&many, 2).1.len(), 2);
}

#[test]
fn query_layout_matches_everything_ipc_query2() {
    let bytes = ipc::build_query(HWND(788_910_usize as *mut c_void), 731, "审计 *.pdf", 30);
    assert_eq!(bytes.len(), 28 + ("审计 *.pdf".encode_utf16().count() + 1) * 2);
    let field = |at: usize| u32::from_le_bytes(bytes[at..at + 4].try_into().unwrap());
    assert_eq!(field(0), 788_910); // reply_hwnd (low 32 bits)
    assert_eq!(field(4), 731); // reply_copydata_message
    assert_eq!(field(8), 0); // search_flags
    assert_eq!(field(12), 0); // offset
    assert_eq!(field(16), 30); // max_results
    assert_eq!(field(20), REQUEST_FLAGS);
    assert_eq!(field(24), SORT_TYPE); // date modified descending
    let tail = &bytes[28..];
    assert_eq!(tail[tail.len() - 2..], [0u8, 0]); // NUL terminator
}

#[test]
fn malformed_and_non_drive_hits_do_not_get_probed_or_offered() {
    let entries = [
        (0, "report.txt", "relative", 0, 0),
        (0, "report.txt", r"\\sample\share", 0, 0),
        (0, r"..\report.txt", "folder", 0, 0),
        (0, "note:stream", "folder", 0, 0),
    ];
    assert_eq!(ipc::parse_list(&fake_list(&entries, 4, None), 4), (4, vec![]));
}

#[test]
fn only_absolute_drive_paths_reach_the_shell() {
    assert_eq!(absolute_path("D:\\Work\\a.pdf"), Ok("D:\\Work\\a.pdf"));
    assert_eq!(absolute_path("C:/"), Ok("C:/"));
    assert!(absolute_path("http://example.com/a").is_err());
    assert!(absolute_path("relative.txt").is_err());
    assert!(absolute_path("D:\\a\nb.txt").is_err());
    assert!(absolute_path("").is_err());
}

#[test]
fn stale_search_confirmation_never_invokes_the_opener() {
    let mut opens = 0;
    for token in ["", "new-file", "new-mount"] {
        assert!(super::with_identity("original", token, || {
            opens += 1;
            Ok(())
        }).is_err());
    }
    assert_eq!(opens, 0);
    super::with_identity("original", "original", || { opens += 1; Ok(()) }).unwrap();
    assert_eq!(opens, 1);
}
