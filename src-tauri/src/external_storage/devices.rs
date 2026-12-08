//! Windows volume discovery for the External Storage plugin.
//!
//! A volume counts as external when it is removable media, or when its storage
//! device reports a USB / SD / MMC bus. The latter matters for USB hard drives,
//! which Windows reports as `DRIVE_FIXED`.

use serde::Serialize;
use std::iter::once;
use windows::Win32::{
    Foundation::{CloseHandle, GENERIC_READ, HANDLE},
    Storage::FileSystem::{
        BusTypeMmc, BusTypeSd, BusTypeUsb, CreateFileW, GetDiskFreeSpaceExW, GetDriveTypeW,
        GetLogicalDrives, GetVolumeInformationW, FILE_ATTRIBUTE_NORMAL, FILE_SHARE_READ,
        FILE_SHARE_WRITE, OPEN_EXISTING,
    },
    System::{
        IO::DeviceIoControl,
        Ioctl::{
            PropertyStandardQuery, StorageDeviceProperty, IOCTL_STORAGE_QUERY_PROPERTY, STORAGE_DESCRIPTOR_HEADER, STORAGE_DEVICE_DESCRIPTOR,
            STORAGE_PROPERTY_QUERY,
        },
    },
};
use windows::core::PCWSTR;

// Win32 drive-type values (kept local so no extra `windows` feature is needed).
const DRIVE_REMOVABLE: u32 = 2;
const DRIVE_CDROM: u32 = 5;

/// Which pictogram the webview draws for a volume.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum DeviceKind {
    /// A USB stick, or a card reader exposing its slot as a removable disk.
    Flash,
    /// An SD / MMC card in a built-in slot.
    Card,
    /// A USB hard drive or SSD, which Windows usually reports as fixed.
    Drive,
}

/// One external volume, as sent to the webview.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalDevice {
    /// Stable across drive-letter changes: volume serial + label.
    pub id: String,
    pub letter: String,
    pub root: String,
    pub label: String,
    pub kind: DeviceKind,
    pub serial: u32,
    pub total_bytes: u64,
    pub free_bytes: u64,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalSnapshot {
    pub devices: Vec<ExternalDevice>,
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(once(0)).collect()
}

/// What the storage device behind `letter` reports about itself.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Probe {
    pub bus: i32,
    pub removable_media: bool,
}

/// Queries `letter` for its bus type and its removable-media flag.
fn probe(letter: char) -> Option<Probe> {
    let path = wide(&format!(r"\\.\{letter}:"));
    // SAFETY: `path` is NUL-terminated and lives for the call; no pointer is
    // retained. Sharing read/write lets the query run while the volume is in use.
    let handle: HANDLE = unsafe {
        CreateFileW(
            PCWSTR(path.as_ptr()),
            GENERIC_READ.0,
            FILE_SHARE_READ | FILE_SHARE_WRITE,
            None,
            OPEN_EXISTING,
            FILE_ATTRIBUTE_NORMAL,
            None,
        )
    }
    .ok()?;

    let result = (|| {
        let query = STORAGE_PROPERTY_QUERY {
            PropertyId: StorageDeviceProperty,
            QueryType: PropertyStandardQuery,
            AdditionalParameters: [0],
        };
        let mut header = STORAGE_DESCRIPTOR_HEADER::default();
        let mut returned = 0u32;
        // SAFETY: both buffers are valid for their declared sizes, and the
        // output pointer receives the descriptor header the kernel fills in.
        unsafe {
            DeviceIoControl(
                handle,
                IOCTL_STORAGE_QUERY_PROPERTY,
                Some(&query as *const STORAGE_PROPERTY_QUERY as *const core::ffi::c_void),
                size_of::<STORAGE_PROPERTY_QUERY>() as u32,
                Some(&mut header as *mut STORAGE_DESCRIPTOR_HEADER as *mut core::ffi::c_void),
                size_of::<STORAGE_DESCRIPTOR_HEADER>() as u32,
                Some(&mut returned),
                None,
            )
            .ok()?;
        }
        let size = header.Size as usize;
        if size < size_of::<STORAGE_DEVICE_DESCRIPTOR>() || returned == 0 {
            return None;
        }
        let mut buffer = vec![0u8; size];
        // SAFETY: `buffer` is `size` bytes long, matching the size just reported.
        unsafe {
            DeviceIoControl(
                handle,
                IOCTL_STORAGE_QUERY_PROPERTY,
                Some(&query as *const STORAGE_PROPERTY_QUERY as *const core::ffi::c_void),
                size_of::<STORAGE_PROPERTY_QUERY>() as u32,
                Some(buffer.as_mut_ptr() as *mut core::ffi::c_void),
                size as u32,
                Some(&mut returned),
                None,
            )
            .ok()?;
            let descriptor = &*(buffer.as_ptr() as *const STORAGE_DEVICE_DESCRIPTOR);
            Some(Probe {
                bus: descriptor.BusType.0,
                removable_media: descriptor.RemovableMedia,
            })
        }
    })();

    // SAFETY: `handle` was opened above and is closed exactly once here.
    let _ = unsafe { CloseHandle(handle) };
    result
}

/// Whether a volume of `drive_type` on a `bus` should be offered to the user.
pub(crate) fn is_external(drive_type: u32, bus: Option<i32>) -> bool {
    if drive_type == DRIVE_CDROM {
        return false;
    }
    if drive_type == DRIVE_REMOVABLE {
        return true;
    }
    matches!(bus, Some(value) if value == BusTypeUsb.0 || value == BusTypeSd.0 || value == BusTypeMmc.0)
}

/// Classifies a volume so the island can draw a stick, a card or a disk.
///
/// SD and MMC buses are unambiguous. Everything else falls back on Windows'
/// removable-media flag: sticks and card readers set it, USB hard drives do not.
pub(crate) fn kind_of(drive_type: u32, probe: Option<Probe>) -> DeviceKind {
    match probe {
        Some(value) if value.bus == BusTypeSd.0 || value.bus == BusTypeMmc.0 => DeviceKind::Card,
        Some(value) if value.removable_media || drive_type == DRIVE_REMOVABLE => DeviceKind::Flash,
        Some(_) => DeviceKind::Drive,
        None if drive_type == DRIVE_REMOVABLE => DeviceKind::Flash,
        None => DeviceKind::Drive,
    }
}

/// Device identity used by the webview's "don't ask until replug" list.
pub(crate) fn device_id(serial: u32, label: &str, letter: char) -> String {
    if serial == 0 || label.is_empty() {
        format!("letter-{letter}")
    } else {
        format!("{:08x}-{}", serial, label)
    }
}

fn read_device(letter: char) -> Option<ExternalDevice> {
    let root = format!("{letter}:\\");
    let root_wide = wide(&root);
    // SAFETY: NUL-terminated root path, valid for the call only.
    let drive_type = unsafe { GetDriveTypeW(PCWSTR(root_wide.as_ptr())) };
    let probe = if drive_type == DRIVE_CDROM { None } else { probe(letter) };
    if !is_external(drive_type, probe.map(|item| item.bus)) {
        return None;
    }

    let mut name = [0u16; 256];
    let mut serial = 0u32;
    // SAFETY: `name` and `serial` are valid locals; the remaining optional
    // outputs are not requested.
    let label = if unsafe {
        GetVolumeInformationW(
            PCWSTR(root_wide.as_ptr()),
            Some(&mut name),
            Some(&mut serial),
            None,
            None,
            None,
        )
    }
    .is_ok()
    {
        let len = name.iter().position(|unit| *unit == 0).unwrap_or(name.len());
        String::from_utf16_lossy(&name[..len])
    } else {
        String::new()
    };

    let mut free = 0u64;
    let mut total = 0u64;
    // SAFETY: both locals are valid u64 outputs for the call.
    if unsafe {
        GetDiskFreeSpaceExW(
            PCWSTR(root_wide.as_ptr()),
            Some(&mut free),
            Some(&mut total),
            None,
        )
    }
    .is_err()
    {
        total = 0;
        free = 0;
    }

    // Zero bytes means no usable media: an empty card slot, a card nobody has
    // formatted, or a volume left behind by an eject that did not remove the
    // device. Offering it would only produce "the device is not ready" (os error
    // 21) the moment the island opens the folder, so skip it instead.
    if total == 0 {
        return None;
    }

    Some(ExternalDevice {
        id: device_id(serial, &label, letter),
        letter: format!("{letter}:"),
        root,
        label,
        kind: kind_of(drive_type, probe),
        serial,
        total_bytes: total,
        free_bytes: free,
    })
}

/// Current external volumes, sorted by drive letter.
pub(crate) fn snapshot() -> ExternalSnapshot {
    // SAFETY: GetLogicalDrives takes no arguments.
    let mask = unsafe { GetLogicalDrives() };
    let mut devices = Vec::new();
    for index in 0..26u32 {
        if mask & (1u32 << index) == 0 {
            continue;
        }
        let letter = char::from(b'A' + index as u8);
        if let Some(device) = read_device(letter) {
            devices.push(device);
        }
    }
    devices.sort_by(|left, right| left.letter.cmp(&right.letter));
    ExternalSnapshot { devices }
}

/// Safe removal for a still-connected volume. A card slot keeps its reader and
/// only releases the card; anything else leaves the way "Safely Remove Hardware"
/// makes it leave.
pub(crate) fn eject(device_id: &str) -> Result<(), String> {
    let device = snapshot()
        .devices
        .into_iter()
        .find(|item| item.id == device_id)
        .ok_or_else(|| "The external storage is no longer connected".to_string())?;
    let letter = device.letter.chars().next().ok_or_else(|| "Invalid drive letter".to_string())?;
    super::eject::eject(letter, device.kind == DeviceKind::Card)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn removable_media_is_external() {
        assert!(is_external(2, None));
        assert!(is_external(2, Some(BusTypeUsb.0)));
    }

    #[test]
    fn usb_fixed_drives_are_external_but_plain_fixed_drives_are_not() {
        assert!(is_external(3, Some(BusTypeUsb.0)));
        assert!(is_external(3, Some(BusTypeSd.0)));
        assert!(is_external(3, Some(BusTypeMmc.0)));
        assert!(!is_external(3, Some(11))); // SATA
        assert!(!is_external(3, None));
        assert!(!is_external(5, Some(BusTypeUsb.0))); // CD-ROM
    }

    #[test]
    fn identity_prefers_volume_serial_and_label() {
        assert_eq!(device_id(0x1234abcd, "USB", 'E'), "1234abcd-USB");
        assert_eq!(device_id(0, "USB", 'F'), "letter-F");
        assert_eq!(device_id(0x1234abcd, "", 'G'), "letter-G");
    }

    #[test]
    fn kinds_separate_sticks_cards_and_disks() {
        let stick = Probe { bus: BusTypeUsb.0, removable_media: true };
        let disk = Probe { bus: BusTypeUsb.0, removable_media: false };
        let card = Probe { bus: BusTypeSd.0, removable_media: true };
        assert_eq!(kind_of(2, Some(stick)), DeviceKind::Flash);
        assert_eq!(kind_of(3, Some(disk)), DeviceKind::Drive);
        assert_eq!(kind_of(3, Some(card)), DeviceKind::Card);
        assert_eq!(kind_of(2, None), DeviceKind::Flash);
        assert_eq!(kind_of(3, None), DeviceKind::Drive);
    }
}
