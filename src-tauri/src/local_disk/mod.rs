//! Local fixed disks for the Disk Management plugin.
//!
//! External volumes stay owned by `external_storage`; this module only claims
//! plain fixed drives (C:, D:, ...). Their ids carry a `local-` prefix so the
//! file commands shared with `external_storage` can resolve them without ever
//! colliding with an external volume id, and so no eject command can reach them.

#[cfg(test)]
mod tests;

use crate::{
    external_storage::devices::{DeviceKind, ExternalDevice},
    win32::volume::{self, VolumeFacts},
};
use serde::Serialize;

/// `GetDriveTypeW` value for a fixed disk.
const DRIVE_FIXED: u32 = 3;

/// Stable bus labels, matching Win32 `STORAGE_BUS_TYPE` values used by `volume.rs`.
const BUS_SCSI: i32 = 1;
const BUS_ATAPI: i32 = 2;
const BUS_ATA: i32 = 3;
const BUS_USB: i32 = 7;
const BUS_RAID: i32 = 8;
const BUS_ISCSI: i32 = 9;
const BUS_SAS: i32 = 10;
const BUS_SATA: i32 = 11;
const BUS_VIRTUAL: i32 = 14;
const BUS_NVME: i32 = 17;

/// One local fixed disk, as sent to the webview.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalDrive {
    pub id: String,
    pub letter: String,
    pub root: String,
    pub label: String,
    pub serial: u32,
    pub total_bytes: u64,
    pub free_bytes: u64,
    pub file_system: String,
    pub bus: &'static str,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSnapshot {
    pub drives: Vec<LocalDrive>,
}

/// A fixed, non-external volume with usable media.
pub(crate) fn is_local(facts: &VolumeFacts) -> bool {
    facts.drive_type == DRIVE_FIXED
        && facts.total_bytes > 0
        && !crate::external_storage::devices::is_external(facts.drive_type, facts.bus)
}

/// Use the same mount binding as external storage, in a separate namespace.
pub(crate) fn device_id(facts: &VolumeFacts) -> String {
    let id = crate::external_storage::devices::device_id(facts.serial, &facts.label, facts.letter);
    format!("local-{id}:{}", facts.mount)
}

pub(crate) fn bus_kind(bus: Option<i32>) -> &'static str {
    match bus {
        Some(BUS_SCSI) => "scsi",
        Some(BUS_ATAPI) => "atapi",
        Some(BUS_ATA) => "ata",
        Some(BUS_USB) => "usb",
        Some(BUS_RAID) => "raid",
        Some(BUS_ISCSI) => "iscsi",
        Some(BUS_SAS) => "sas",
        Some(BUS_SATA) => "sata",
        Some(BUS_VIRTUAL) => "virtual",
        Some(BUS_NVME) => "nvme",
        _ => "unknown",
    }
}

fn as_drive(facts: &VolumeFacts) -> LocalDrive {
    LocalDrive {
        id: device_id(facts),
        letter: format!("{}:", facts.letter),
        root: format!("{}:\\", facts.letter),
        label: facts.label.clone(),
        serial: facts.serial,
        total_bytes: facts.total_bytes,
        free_bytes: facts.free_bytes,
        file_system: facts.file_system.clone(),
        bus: bus_kind(facts.bus),
    }
}

/// Current local fixed disks, sorted by drive letter.
pub(crate) fn snapshot() -> LocalSnapshot {
    let mut drives: Vec<LocalDrive> = volume::volumes()
        .iter()
        .filter(|facts| is_local(facts))
        .map(as_drive)
        .collect();
    drives.sort_by(|left, right| left.letter.cmp(&right.letter));
    LocalSnapshot { drives }
}

/// Presents a local disk in the shape the shared file commands expect.
fn as_external_device(facts: &VolumeFacts) -> ExternalDevice {
    ExternalDevice {
        id: device_id(facts),
        letter: format!("{}:", facts.letter),
        root: format!("{}:\\", facts.letter),
        label: facts.label.clone(),
        kind: DeviceKind::Drive,
        eject_identity: None,
        serial: facts.serial,
        total_bytes: facts.total_bytes,
        free_bytes: facts.free_bytes,
    }
}

/// Resolves a `local-*` id for the shared file commands.
pub(crate) fn external_device_by_id(id: &str) -> Result<ExternalDevice, String> {
    if !id.starts_with("local-") {
        return Err("The disk is no longer connected".to_string());
    }
    volume::volumes()
        .into_iter()
        .find(|facts| is_local(facts) && device_id(facts) == id)
        .map(|facts| as_external_device(&facts))
        .ok_or_else(|| "The local disk is no longer available".to_string())
}

/// Opens the drive root in Explorer.
pub(crate) fn open_drive(letter: String, device_id: String) -> Result<(), String> {
    let device = external_device_by_id(&device_id)?;
    if device.letter != letter {
        return Err("The local disk has changed".into());
    }
    let root = device.root;
    tauri_plugin_opener::open_path(&root, None::<&str>)
        .map_err(|error| format!("Cannot open {}: {error}", root.trim_end_matches('\\')))
}

#[tauri::command]
pub(crate) async fn local_disk_list_drives() -> Result<LocalSnapshot, String> {
    crate::external_storage::blocking(|| Ok(snapshot())).await
}

#[tauri::command]
pub(crate) async fn local_disk_open_drive(letter: String, device_id: String) -> Result<(), String> {
    crate::external_storage::blocking(move || open_drive(letter, device_id)).await
}

macro_rules! tauri_commands {
    ($next:ident [$($done:tt)*] $($rest:tt)*) => {
        $next!([$($done)*
            crate::local_disk::local_disk_list_drives,
            crate::local_disk::local_disk_open_drive,
        ] $($rest)*)
    };
}
pub(crate) use tauri_commands;
