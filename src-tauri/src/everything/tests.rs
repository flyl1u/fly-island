//! Unit tests for the Everything IPC1 layout and the path guard. Everything
//! itself is not required for these tests: replies are built byte-for-byte.

use super::{absolute_path, ipc, EverythingHit};
use std::ffi::c_void;
use windows::Win32::Foundation::HWND;

/// Builds an `EVERYTHING_IPC_LISTW` reply with the strings appended after the
/// header and item array, exactly as Everything lays it out.
fn fake_list(entries: &[(u32, &str, &str)], total: u32, numitems: Option<u32>) -> Vec<u8> {
    let mut bytes = vec![0u8; 28 + 12 * entries.len()];
    bytes[8..12].copy_from_slice(&total.to_le_bytes());
    bytes[20..24].copy_from_slice(&numitems.unwrap_or(entries.len() as u32).to_le_bytes());
    for (index, (flags, name, path)) in entries.iter().enumerate() {
        let name_offset = bytes.len() as u32;
        for unit in name.encode_utf16() {
            bytes.extend_from_slice(&unit.to_le_bytes());
        }
        bytes.extend_from_slice(&0u16.to_le_bytes());
        let path_offset = bytes.len() as u32;
        for unit in path.encode_utf16() {
            bytes.extend_from_slice(&unit.to_le_bytes());
        }
        bytes.extend_from_slice(&0u16.to_le_bytes());
        let at = 28 + 12 * index;
        bytes[at..at + 4].copy_from_slice(&flags.to_le_bytes());
        bytes[at + 4..at + 8].copy_from_slice(&name_offset.to_le_bytes());
        bytes[at + 8..at + 12].copy_from_slice(&path_offset.to_le_bytes());
    }
    bytes
}

#[test]
fn parses_full_paths_folder_flags_and_the_total() {
    let bytes = fake_list(
        &[
            (0, "report.pdf", "D:\\Work"),
            (1, "审计", "D:\\Work\\底稿"),
            (0, "Everything.ini", "C:\\Program Files\\Everything"),
        ],
        93710,
        None,
    );
    let (total, hits) = ipc::parse_list(&bytes, 30);
    assert_eq!(total, 93710);
    assert_eq!(
        hits,
        vec![
            EverythingHit {
                path: "D:\\Work\\report.pdf".to_string(),
                name: "report.pdf".to_string(),
                is_dir: false,
            },
            EverythingHit {
                path: "D:\\Work\\底稿\\审计".to_string(),
                name: "审计".to_string(),
                is_dir: true,
            },
            EverythingHit {
                path: "C:\\Program Files\\Everything\\Everything.ini".to_string(),
                name: "Everything.ini".to_string(),
                is_dir: false,
            },
        ]
    );
}

#[test]
fn root_paths_do_not_gain_a_second_separator() {
    let bytes = fake_list(&[(0, "pagefile.sys", "C:\\")], 1, None);
    let (_, hits) = ipc::parse_list(&bytes, 10);
    assert_eq!(hits[0].path, "C:\\pagefile.sys");
}

#[test]
fn malformed_replies_stay_bounds_checked() {
    assert_eq!(ipc::parse_list(&[], 10), (0, vec![]));
    assert_eq!(ipc::parse_list(&[0u8; 27], 10), (0, vec![]));
    // A lying numitems must not read past the buffer.
    let bytes = fake_list(&[(0, "a.txt", "C:\\")], 1, Some(50));
    let (_, hits) = ipc::parse_list(&bytes, 100);
    assert_eq!(hits.len(), 1);
    // An offset pointing outside the reply is skipped, not dereferenced.
    let mut broken = fake_list(&[(0, "a.txt", "C:\\")], 1, None);
    let at = 28 + 8;
    broken[at..at + 4].copy_from_slice(&u32::MAX.to_le_bytes());
    let (_, hits) = ipc::parse_list(&broken, 10);
    assert!(hits.is_empty());
    // The caller's limit is respected even for a well-formed long reply.
    let many = fake_list(
        &[(0, "a", "C:\\"), (0, "b", "C:\\"), (0, "c", "C:\\")],
        3,
        None,
    );
    assert_eq!(ipc::parse_list(&many, 2).1.len(), 2);
}

#[test]
fn query_layout_matches_everything_ipc_queryw() {
    let bytes = ipc::build_query(HWND(788_910_usize as *mut c_void), "审计 *.pdf", 30);
    assert_eq!(bytes.len(), 20 + ("审计 *.pdf".encode_utf16().count() + 1) * 2);
    let field = |at: usize| u32::from_le_bytes(bytes[at..at + 4].try_into().unwrap());
    assert_eq!(field(0), 788_910); // reply_hwnd (low 32 bits)
    assert_eq!(field(4), 0); // reply_copydata_message
    assert_eq!(field(8), 0); // search_flags
    assert_eq!(field(12), 0); // offset
    assert_eq!(field(16), 30); // max_results
    let tail = &bytes[20..];
    assert_eq!(tail[tail.len() - 2..], [0u8, 0]); // NUL terminator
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
