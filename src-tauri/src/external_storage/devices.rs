//! Which volumes count as external storage, and how each one is drawn.
//!
//! A volume counts as external when it is removable media, or when its storage
//! device reports a USB / SD / MMC bus. The latter matters for USB hard drives,
//! which Windows reports as `DRIVE_FIXED`. All Win32 access lives in
//! `win32::volume`; this module only classifies what it returns.

use serde::Serialize;

use crate::win32::{volume::{self, VolumeFacts}, volume_eject::{self, EjectIdentity}};

// Win32 drive-type values (kept local so no extra `windows` feature is needed).
const DRIVE_REMOVABLE: u32 = 2;
const DRIVE_CDROM: u32 = 5;
const BUS_USB: i32 = 7;
const BUS_SD: i32 = 12;
const BUS_MMC: i32 = 13;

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
    /// Bound to the selected mount, including for cloned volumes.
    pub id: String,
    #[serde(skip)]
    pub eject_identity: Option<EjectIdentity>,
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

/// Whether a volume of `drive_type` on `bus` should be offered to the user.
pub(crate) fn is_external(drive_type: u32, bus: Option<i32>) -> bool {
    if drive_type == DRIVE_CDROM {
        return false;
    }
    if drive_type == DRIVE_REMOVABLE {
        return true;
    }
    matches!(bus, Some(value) if value == BUS_USB || value == BUS_SD || value == BUS_MMC)
}

/// Classifies a volume so the island can draw a stick, a card or a disk.
///
/// SD and MMC buses are unambiguous. Everything else falls back on Windows'
/// removable-media flag: sticks and card readers set it, USB hard drives do not.
pub(crate) fn kind_of(drive_type: u32, bus: Option<i32>, removable_media: bool) -> DeviceKind {
    if matches!(bus, Some(value) if value == BUS_SD || value == BUS_MMC) {
        return DeviceKind::Card;
    }
    if removable_media || drive_type == DRIVE_REMOVABLE {
        return DeviceKind::Flash;
    }
    DeviceKind::Drive
}

/// Cloned volumes can share both serial and label. Bind commands to the
/// selected mount, retaining the serial even for unlabelled media.
pub(crate) fn device_id(serial: u32, label: &str, letter: char) -> String {
    format!("{letter}:{serial:08x}-{label}")
}

fn as_device(facts: VolumeFacts, need_media: bool) -> Option<ExternalDevice> {
    if !is_external(facts.drive_type, facts.bus) {
        return None;
    }
    // Zero bytes means no usable media: an empty card slot, a card nobody has
    // formatted, or a volume left behind by an eject that did not remove the
    // device. Offering it would only produce "the device is not ready" (os error
    // 21) the moment the island opens the folder, so skip it instead.
    if need_media && facts.total_bytes == 0 {
        return None;
    }
    let eject_identity = if facts.total_bytes > 0 {
        volume_eject::identify(facts.letter, &facts.mount).ok()
    } else {
        None
    };
    let node = eject_identity.as_ref().map(EjectIdentity::key).unwrap_or_default();
    let id = device_id(facts.serial, &facts.label, facts.letter);
    Some(ExternalDevice {
        id: format!("{id}:{}:{node}", facts.mount),
        eject_identity,
        letter: format!("{}:", facts.letter),
        root: format!("{}:\\", facts.letter),
        label: facts.label,
        kind: kind_of(facts.drive_type, facts.bus, facts.removable_media),
        serial: facts.serial,
        total_bytes: facts.total_bytes,
        free_bytes: facts.free_bytes,
    })
}

/// Current external volumes, sorted by drive letter.
pub(crate) fn snapshot() -> ExternalSnapshot {
    let mut devices: Vec<ExternalDevice> = volume::volumes()
        .into_iter()
        .filter_map(|facts| as_device(facts, true))
        .collect();
    devices.sort_by(|left, right| left.letter.cmp(&right.letter));
    ExternalSnapshot { devices }
}

fn lookup(device_id: &str, need_media: bool) -> Option<ExternalDevice> {
    volume::volumes()
        .into_iter()
        .filter_map(|facts| as_device(facts, need_media))
        .find(|item| item.id == device_id)
}

/// Resolve only in the requested namespace, requiring usable media for file operations.
///
/// Local disks are never listed in `snapshot()` and never ejected, but the
/// file commands shared with the Disk Management plugin use this lookup so a
/// local drive can be browsed with the exact same path confinement and
/// clipboard/recycle-bin behavior.
pub(crate) fn device_by_id(device_id: &str) -> Result<ExternalDevice, String> {
    if device_id.starts_with("local-") {
        return crate::local_disk::external_device_by_id(device_id);
    }
    lookup(device_id, true).ok_or_else(|| "The external storage is no longer connected".to_string())
}

/// Safe removal for a still-connected volume. A card slot keeps its reader and
/// only releases the card; anything else leaves the way "Safely Remove Hardware"
/// makes it leave.
pub(crate) fn eject(device_id: &str) -> Result<(), String> {
    static EJECTING: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _guard = EJECTING.try_lock().map_err(|_| "Removal is already in progress")?;
    let device = lookup(device_id, true)
        .ok_or_else(|| "The selected device changed. Do not unplug it.".to_string())?;
    let identity = device.eject_identity.ok_or("Windows could not verify this device. Do not unplug it.")?;
    volume_eject::eject_volume(&identity, device.kind == DeviceKind::Card)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn removable_media_is_external() {
        assert!(is_external(2, None));
        assert!(is_external(2, Some(BUS_USB)));
    }

    #[test]
    fn usb_fixed_drives_are_external_but_plain_fixed_drives_are_not() {
        assert!(is_external(3, Some(BUS_USB)));
        assert!(is_external(3, Some(BUS_SD)));
        assert!(is_external(3, Some(BUS_MMC)));
        assert!(!is_external(3, Some(11))); // SATA
        assert!(!is_external(3, None));
        assert!(!is_external(5, Some(BUS_USB))); // CD-ROM
    }

    #[test]
    fn mount_ids_distinguish_clones_and_unlabelled_media() {
        assert_ne!(device_id(42, "clone", 'α'), device_id(42, "clone", 'β'));
        assert_ne!(device_id(1, "", 'α'), device_id(2, "", 'α'));
        assert_ne!(device_id(0, "old", 'α'), device_id(0, "new", 'α'));
    }

    #[test]
    fn kinds_separate_sticks_cards_and_disks() {
        assert_eq!(kind_of(2, Some(BUS_USB), true), DeviceKind::Flash);
        assert_eq!(kind_of(3, Some(BUS_USB), false), DeviceKind::Drive);
        assert_eq!(kind_of(3, Some(BUS_SD), true), DeviceKind::Card);
        assert_eq!(kind_of(2, None, false), DeviceKind::Flash);
        assert_eq!(kind_of(3, None, false), DeviceKind::Drive);
    }

    /// An empty slot has no verifiable eject identity.
    #[test]
    fn empty_slots_and_ghost_volumes_are_skipped() {
        let facts = VolumeFacts {
            letter: 'E',
            label: "CARD".into(),
            mount: "test".into(),
            serial: 1,
            file_system: "FAT32".into(),
            total_bytes: 0,
            free_bytes: 0,
            drive_type: 2,
            bus: Some(BUS_SD),
            removable_media: true,
        };
        assert!(as_device(facts.clone(), true).is_none());
        assert_eq!(as_device(facts, false).map(|item| item.letter), Some("E:".into()));
    }
}
