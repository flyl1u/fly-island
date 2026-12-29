use super::*;

fn facts(letter: char, drive_type: u32, bus: Option<i32>, serial: u32, label: &str) -> VolumeFacts {
    VolumeFacts {
        letter,
        mount: "test".to_string(),
        label: label.into(),
        serial,
        file_system: "NTFS".into(),
        total_bytes: 500 * 1024 * 1024 * 1024,
        free_bytes: 200 * 1024 * 1024 * 1024,
        drive_type,
        bus,
        removable_media: false,
    }
}

#[test]
fn fixed_non_external_drives_are_local() {
    assert!(is_local(&facts('C', DRIVE_FIXED, Some(BUS_NVME), 1, "System")));
    assert!(is_local(&facts('D', DRIVE_FIXED, Some(BUS_SATA), 2, "Data")));
    assert!(is_local(&facts('E', DRIVE_FIXED, None, 3, "Plain")));
}

#[test]
fn removable_external_and_empty_volumes_are_not_local() {
    assert!(!is_local(&facts('F', 2, Some(BUS_USB), 4, "USB"))); // removable
    assert!(!is_local(&facts('G', DRIVE_FIXED, Some(BUS_USB), 5, "USB HDD")));
    assert!(!is_local(&facts('H', 5, None, 6, "DVD"))); // CD-ROM
    assert!(!is_local(&facts('I', 4, None, 7, "Network"))); // remote
    let mut empty = facts('C', DRIVE_FIXED, Some(BUS_SATA), 8, "Empty");
    empty.total_bytes = 0;
    assert!(!is_local(&empty));
}

#[test]
fn local_ids_are_prefixed_and_stable() {
    let first = facts('α', DRIVE_FIXED, None, 42, "clone");
    let second = facts('β', DRIVE_FIXED, None, 42, "clone");
    assert!(device_id(&first).starts_with("local-"));
    assert_ne!(device_id(&first), device_id(&second));
    assert_ne!(device_id(&facts('α', DRIVE_FIXED, None, 0, "")),
        device_id(&facts('α', DRIVE_FIXED, None, 1, "")));
}

#[test]
fn bus_kinds_are_stable_codes() {
    assert_eq!(bus_kind(Some(BUS_NVME)), "nvme");
    assert_eq!(bus_kind(Some(BUS_SATA)), "sata");
    assert_eq!(bus_kind(Some(BUS_USB)), "usb");
    assert_eq!(bus_kind(Some(BUS_VIRTUAL)), "virtual");
    assert_eq!(bus_kind(None), "unknown");
    assert_eq!(bus_kind(Some(99)), "unknown");
}

#[test]
#[ignore = "enumerates real local volumes"]
fn snapshot_lists_real_local_fixed_drives() {
    let drives = snapshot().drives;
    assert!(!drives.is_empty(), "Windows should expose at least one local fixed disk");
    for drive in &drives {
        assert!(drive.id.starts_with("local-"), "unexpected id: {}", drive.id);
        assert!(drive.total_bytes > 0);
        assert!(drive.file_system == "NTFS" || drive.file_system == "exFAT" || !drive.file_system.is_empty());
    }
}

#[test]
#[ignore = "resolves a real local volume"]
fn shared_file_commands_resolve_local_drive_and_confine_paths() {
    let drive = snapshot().drives.into_iter().next().unwrap();
    let (device, root) = crate::external_storage::entries::resolve(&drive.id, "").unwrap();
    assert_eq!(device.id, drive.id);
    let canonical = root.to_string_lossy().replace('\\', "/");
    assert!(canonical.starts_with(&format!("//?/{}/", drive.letter)),
        "unexpected canonical root: {canonical}");
    assert!(crate::external_storage::entries::resolve(&drive.id, "../escape").is_err());
    assert!(crate::external_storage::entries::resolve(&drive.id, "D:/escape").is_err());
}

#[test]
fn external_device_by_id_refuses_non_local_ids() {
    assert!(external_device_by_id("letter-C").is_err());
    assert!(external_device_by_id("1234abcd-System").is_err());
    assert!(external_device_by_id("").is_err());
}
