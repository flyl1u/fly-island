//! Safe removal for one volume.
//!
//! Two different jobs hide behind "eject":
//!
//! * a card slot keeps its device — only the media leaves;
//! * a stick or a USB disk has to disappear entirely, which is a PnP removal of a
//!   device node.
//!
//! Three things about the second case are not obvious and cost a lot to learn:
//!
//! * The disk node is the wrong target on at least one common stick: its driver
//!   answers `PNP_VetoIllegalDeviceRequest` (veto 8), while the USB device above it
//!   accepts the very same request. Both are therefore asked, nearest first.
//! * `IOCTL_STORAGE_EJECT_MEDIA`, the tray's fallback, reports success on that same
//!   stick and does nothing at all. A request is only believed once the volume has
//!   actually stopped answering, which is why every path ends in `settle`.
//! * Nothing is dismounted up front. Releasing the volume first leaves its drive
//!   letter behind pointing at nothing, and then the eject has to reopen a volume
//!   that is not ready yet — which is why one click sometimes worked and sometimes
//!   only the second one did. The volume is only released when the polite request
//!   was refused because another program still holds a file.
//!
//! Finding the node is the last trap: a volume's parent in the device tree is
//! `ROOT\VOLMGR`, not its disk, so climbing up from the volume never reaches
//! `USBSTOR`. What a volume and its disk do share is the storage device number,
//! which is how the shell pairs them and how they are paired below.

use std::{
    ffi::c_void,
    mem::size_of,
    ptr::addr_of_mut,
    time::{Duration, Instant},
};

use windows::{
    core::PCWSTR,
    Win32::{
        Devices::DeviceAndDriverInstallation::{
            CM_Get_Device_IDW, CM_Get_Device_Interface_ListW, CM_Get_Device_Interface_List_SizeW,
            CM_Get_Parent, CM_Locate_DevNodeW, CM_Request_Device_EjectW,
            CM_GET_DEVICE_INTERFACE_LIST_PRESENT, CM_LOCATE_DEVNODE_NORMAL, CR_SUCCESS, PNP_VETO_TYPE,
        },
        Foundation::{CloseHandle, GENERIC_READ, GENERIC_WRITE, HANDLE},
        Storage::FileSystem::{
            CreateFileW, ReadFile, FILE_ATTRIBUTE_NORMAL, FILE_SHARE_READ, FILE_SHARE_WRITE,
            OPEN_EXISTING,
        },
        System::{
            IO::DeviceIoControl,
            Ioctl::{
                FSCTL_DISMOUNT_VOLUME, FSCTL_LOCK_VOLUME, GUID_DEVINTERFACE_DISK,
                IOCTL_STORAGE_EJECT_MEDIA, IOCTL_STORAGE_GET_DEVICE_NUMBER, IOCTL_STORAGE_MEDIA_REMOVAL,
                PREVENT_MEDIA_REMOVAL, STORAGE_DEVICE_NUMBER,
            },
        },
    },
};

/// A refused eject usually means another process still holds a handle and lets
/// go a moment later, so the request is worth repeating.
const EJECT_ATTEMPTS: usize = 3;

const RETRY_PAUSE: Duration = Duration::from_millis(200);

/// One read is enough to make the mount manager re-mount the volume; 4096 bytes
/// also covers 4Kn media, whose sector is eight times the classic 512.
const REMOUNT_READ: usize = 4096;

/// A removal completes asynchronously; a request that reported success is only
/// believed once the device stops answering.
const REMOVAL_TIMEOUT: Duration = Duration::from_millis(1500);

const REMOVAL_POLL: Duration = Duration::from_millis(60);

/// A handle that closes itself on every exit path.
struct DeviceHandle(HANDLE);

impl Drop for DeviceHandle {
    fn drop(&mut self) {
        // SAFETY: `open_path` owns exactly one handle and this is its only close.
        let _ = unsafe { CloseHandle(self.0) };
    }
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

/// Ejects the volume mounted at `letter` (for example `E`).
///
/// `keep_reader` is set for a card slot: the reader must stay connected so the
/// next card is seen, which is why only the media is released.
pub(crate) fn eject_volume(letter: char, keep_reader: bool) -> Result<(), String> {
    if keep_reader {
        release_volume(letter, IOCTL_STORAGE_EJECT_MEDIA)?;
        return settle(letter).ok_or_else(|| "The card could not be released".to_string());
    }
    let candidates = removal_candidates(letter);
    let mut refusals = Vec::new();
    let mut nodes = Vec::new();
    match &candidates {
        Ok(found) => {
            nodes.clone_from(found);
            // Politeness first: if the device simply leaves, nothing is forced and
            // the mount manager cleans the drive letter up itself.
            if request_eject_from(&nodes, 1, &mut refusals) {
                return settle(letter).ok_or_else(|| "The device did not leave".to_string());
            }
        }
        Err(reason) => refusals.push(reason.clone()),
    }
    // Refused while there is a device to ask. The refusal names the program
    // holding a file — the same reason the tray icon gives. Only a volume that
    // can be locked may be dismounted: otherwise a live writer's handle would
    // be invalidated, so stop here and tell the user instead.
    if !nodes.is_empty() {
        if let Err(reason) = release_volume(letter, FSCTL_DISMOUNT_VOLUME) {
            refusals.push(reason);
            return Err(refusals.join(" — "));
        }
        if request_eject_from(&nodes, EJECT_ATTEMPTS, &mut refusals) && settle(letter).is_some() {
            return Ok(());
        }
    }
    // No removable node matched: last resort for drives that only let go of
    // their media. It silently does nothing on some sticks, which `settle` is
    // there to catch instead of reporting a phantom success.
    match release_volume(letter, IOCTL_STORAGE_EJECT_MEDIA) {
        Ok(()) if settle(letter).is_some() => return Ok(()),
        Ok(()) => refusals.push("The device is still connected".to_string()),
        Err(reason) => refusals.push(reason),
    }
    if !nodes.is_empty() {
        // Only the PnP retry above actually dismounted the volume.
        let _ = remount(letter);
    }
    Err(refusals.join(" — "))
}

/// Waits for the removal to actually happen and reports whether the volume is
/// gone. A volume an earlier attempt only dismounted still answers the device
/// query, so it does not count as gone.
fn settle(letter: char) -> Option<()> {
    let deadline = Instant::now() + REMOVAL_TIMEOUT;
    loop {
        if !present(letter) {
            return Some(());
        }
        if Instant::now() >= deadline {
            return None;
        }
        std::thread::sleep(REMOVAL_POLL);
    }
}

/// Whether the device behind `letter` still answers.
fn present(letter: char) -> bool {
    device_number(&format!(r"\\.\{letter}:")).is_some()
}

/// Opens any device path for the control codes below.
fn open_path(path: &str, access: u32) -> Result<DeviceHandle, String> {
    let path = wide(path);
    // SAFETY: `path` is NUL-terminated and only borrowed for the call; the handle
    // is owned by the returned guard.
    let handle = unsafe {
        CreateFileW(
            PCWSTR(path.as_ptr()),
            access,
            FILE_SHARE_READ | FILE_SHARE_WRITE,
            None,
            OPEN_EXISTING,
            FILE_ATTRIBUTE_NORMAL,
            None,
        )
    }
    .map_err(|error| format!("Cannot access the device: {error}"))?;
    Ok(DeviceHandle(handle))
}

/// Opens `\\.\X:` for the control codes below.
fn open_volume(letter: char, access: u32) -> Result<DeviceHandle, String> {
    open_path(&format!(r"\\.\{letter}:"), access)
}

/// A control code that needs no buffers.
fn control(handle: &DeviceHandle, code: u32) -> windows::core::Result<()> {
    // SAFETY: none of these codes takes an input or output buffer, and the handle
    // is owned by the guard and still open here.
    unsafe { DeviceIoControl(handle.0, code, None, 0, None, 0, None, None) }
}

/// `IOCTL_STORAGE_MEDIA_REMOVAL`, the one code that reads a struct.
fn control_media(handle: &DeviceHandle, allow_out: &PREVENT_MEDIA_REMOVAL) -> windows::core::Result<()> {
    // SAFETY: `allow_out` outlives the call and its size is what the code expects.
    unsafe {
        DeviceIoControl(
            handle.0,
            IOCTL_STORAGE_MEDIA_REMOVAL,
            Some(allow_out as *const PREVENT_MEDIA_REMOVAL as *const c_void),
            size_of::<PREVENT_MEDIA_REMOVAL>() as u32,
            None,
            0,
            None,
            None,
        )
    }
}

/// Both media eject (including the no-node fallback) and dismount require
/// exclusive access. Keep the same handle alive until the request completes.
fn release_volume(letter: char, action: u32) -> Result<(), String> {
    let handle = open_volume(letter, GENERIC_READ.0 | GENERIC_WRITE.0)?;
    lock_then_release(action, |code| {
        if code != FSCTL_LOCK_VOLUME {
            let allow_out = PREVENT_MEDIA_REMOVAL { PreventMediaRemoval: false };
            let _ = control_media(&handle, &allow_out);
        }
        control(&handle, code).map_err(|error| error.to_string())
    })
}

fn lock_then_release(action: u32, mut send: impl FnMut(u32) -> Result<(), String>) -> Result<(), String> {
    send(FSCTL_LOCK_VOLUME)
        .map_err(|error| format!("The volume is in use and could not be locked: {error}"))?;
    send(action).map_err(|error| format!("The volume could not be released: {error}"))
}

/// Best effort recovery: a fresh mount request wakes a volume that an earlier
/// failed attempt left dismounted, instead of it answering "not ready" until the
/// next replug.
fn remount(letter: char) -> Result<(), String> {
    let handle = open_volume(letter, GENERIC_READ.0)?;
    let mut sector = [0u8; REMOUNT_READ];
    let mut read = 0u32;
    // SAFETY: the buffer is sized for 4Kn media and the read is a plain volume
    // read; `read` receives the byte count.
    let result = unsafe { ReadFile(handle.0, Some(&mut sector), Some(&mut read), None) };
    result.map_err(|error| format!("The volume could not be restored: {error}"))
}

/// The storage device number a volume or a disk reports.
///
/// Nothing is requested in the access mask: both codes below are `FILE_ANY_ACCESS`,
/// and asking for read rights on a raw disk needs administrator rights.
fn device_number(path: &str) -> Option<STORAGE_DEVICE_NUMBER> {
    let handle = open_path(path, 0).ok()?;
    let mut number = STORAGE_DEVICE_NUMBER {
        DeviceType: 0,
        DeviceNumber: 0,
        PartitionNumber: 0,
    };
    let mut returned = 0u32;
    // SAFETY: `number` is exactly the structure this code writes, and it outlives
    // the call that writes it.
    unsafe {
        DeviceIoControl(
            handle.0,
            IOCTL_STORAGE_GET_DEVICE_NUMBER,
            None,
            0,
            Some(addr_of_mut!(number).cast()),
            size_of::<STORAGE_DEVICE_NUMBER>() as u32,
            Some(&mut returned),
            None,
        )
    }
    .ok()?;
    Some(number)
}

/// Every disk interface, for example
/// `\\?\usbstor#disk&ven_sandisk&prod_extreme_pro&rev_0#11311678ec53&0#{53f56307-…}`.
fn disk_interfaces() -> Result<Vec<String>, String> {
    let mut size = 0u32;
    // SAFETY: only the size out-parameter is written; no buffers are involved.
    if unsafe {
        CM_Get_Device_Interface_List_SizeW(
            &mut size,
            &GUID_DEVINTERFACE_DISK,
            PCWSTR::null(),
            CM_GET_DEVICE_INTERFACE_LIST_PRESENT,
        )
    } != CR_SUCCESS
        || size == 0
    {
        return Err("Windows could not list the connected disks".to_string());
    }
    let mut buffer = vec![0u16; size as usize];
    // SAFETY: `buffer` is exactly `size` UTF-16 units, as the sizing call asked.
    if unsafe {
        CM_Get_Device_Interface_ListW(
            &GUID_DEVINTERFACE_DISK,
            PCWSTR::null(),
            &mut buffer,
            CM_GET_DEVICE_INTERFACE_LIST_PRESENT,
        )
    } != CR_SUCCESS
    {
        return Err("Windows could not list the connected disks".to_string());
    }
    Ok(buffer
        .split(|unit| *unit == 0)
        .filter(|part| !part.is_empty())
        .map(String::from_utf16_lossy)
        .collect())
}

/// `\\?\usbstor#disk&ven_x#1234#{53f56307-…}` → `usbstor\disk&ven_x\1234`.
///
/// An interface path is the device instance path with `\` written as `#`, followed
/// by the interface class GUID, which is why the two separators differ.
fn instance_id(interface: &str) -> Option<String> {
    let path = interface.strip_prefix(r"\\?\")?.split("#{").next()?;
    if path.is_empty() {
        return None;
    }
    Some(path.replace('#', "\\"))
}

/// Whether an instance ID names storage a user may unplug, judged from its
/// enumerator alone.
fn is_storage(id: &str) -> bool {
    let upper = id.to_uppercase();
    upper.starts_with("USBSTOR\\") || upper.starts_with("SD\\") || upper.starts_with("MMC\\")
}

/// UASP enclosures (Samsung T7, most NVMe cases) enumerate as `SCSI\Disk&…`,
/// while the system disk does too. What separates them is the USB device in
/// their parent chain, not the enumerator string.
fn is_usb_attached_disk(id: &str, ancestors: &[String]) -> bool {
    id.to_uppercase().starts_with("SCSI\\DISK")
        && ancestors.iter().any(|ancestor| is_usb_device(ancestor))
}

/// Whether an instance ID names a hub rather than the device behind it.
fn is_hub(id: &str) -> bool {
    let upper = id.to_uppercase();
    upper.starts_with("USB\\ROOT_HUB") || upper.contains("&CLASS_09")
}

/// Whether an instance ID names a USB device that may be removed as a whole.
fn is_usb_device(id: &str) -> bool {
    id.to_uppercase().starts_with("USB\\VID_") && !is_hub(id)
}

/// Devnodes to ask, nearest first: the disk, then the USB device carrying it.
///
/// A stick may refuse to eject the disk node — its driver answers
/// `PNP_VetoIllegalDeviceRequest` — while accepting the same request for the USB
/// device above it, which is what "safely remove" ends up removing.
fn removal_candidates(letter: char) -> Result<Vec<u32>, String> {
    let disk = storage_node(letter)?;
    let mut nodes = vec![disk];
    // The USB device is not always the direct parent: a UASP bridge puts a SCSI
    // enumerator in between. Take the first USB device anywhere above the disk.
    if let Some(parent) = parent_chain(disk).iter().find(|id| is_usb_device(id)) {
        if let Ok(node) = locate(parent) {
            nodes.push(node);
        }
    }
    Ok(nodes)
}

/// Instance IDs of the devices above `node`, nearest first.
fn parent_chain(node: u32) -> Vec<String> {
    let mut chain = Vec::new();
    let mut current = node;
    for _ in 0..8 {
        let mut parent = 0u32;
        // SAFETY: `parent` is a single out-parameter owned by this frame, and
        // `current` is a devnode handle returned by Windows.
        if unsafe { CM_Get_Parent(&mut parent, current, 0) } != CR_SUCCESS {
            break;
        }
        let id = device_id(parent);
        if id.is_empty() {
            break;
        }
        chain.push(id);
        current = parent;
    }
    chain
}

/// The storage devnode that exposes the volume mounted at `letter`.
///
/// A disk can carry several partitions, and a partition's volume reports the same
/// device number as the disk it lives on, so the first match is the disk itself.
fn storage_node(letter: char) -> Result<u32, String> {
    let target = device_number(&format!(r"\\.\{letter}:"))
        .ok_or_else(|| "This volume does not report its disk".to_string())?;
    for interface in disk_interfaces()? {
        let Some(id) = instance_id(&interface) else {
            continue;
        };
        let Some(node) = locate(&id).ok() else {
            continue;
        };
        if !is_storage(&id) && !is_usb_attached_disk(&id, &parent_chain(node)) {
            continue;
        }
        let disk = device_number(&interface);
        if disk.is_none_or(|disk| disk.DeviceNumber != target.DeviceNumber) {
            continue;
        }
        return Ok(node);
    }
    Err("This volume is not exposed by a removable device".to_string())
}

/// Devnode of the device with instance ID `id`.
fn locate(id: &str) -> Result<u32, String> {
    let id = wide(id);
    let mut node = 0u32;
    // SAFETY: the ID is NUL-terminated and outlives the call.
    if unsafe { CM_Locate_DevNodeW(&mut node, PCWSTR(id.as_ptr()), CM_LOCATE_DEVNODE_NORMAL) }
        != CR_SUCCESS
    {
        return Err("Windows could not open the device node of this volume".to_string());
    }
    Ok(node)
}

/// Device instance ID of `node`, or an empty string when it cannot be read.
fn device_id(node: u32) -> String {
    let mut buffer = [0u16; 512];
    // SAFETY: the buffer is owned by this frame and sized in UTF-16 units.
    if unsafe { CM_Get_Device_IDW(node, &mut buffer, 0) } != CR_SUCCESS {
        return String::new();
    }
    String::from_utf16_lossy(&buffer).trim_end_matches('\0').to_string()
}

/// Asks every candidate in turn until one of them accepts the request.
fn request_eject_from(nodes: &[u32], attempts: usize, refusals: &mut Vec<String>) -> bool {
    for node in nodes {
        match request_eject(*node, attempts) {
            Ok(()) => return true,
            Err(reason) => {
                if !refusals.contains(&reason) {
                    refusals.push(reason);
                }
            }
        }
    }
    false
}

/// Repeated PnP eject: the request the tray icon sends.
fn request_eject(node: u32, attempts: usize) -> Result<(), String> {
    let mut last = String::new();
    for attempt in 0..attempts {
        if attempt > 0 {
            std::thread::sleep(RETRY_PAUSE);
        }
        match request_eject_once(node) {
            Ok(()) => return Ok(()),
            Err(reason) => last = reason,
        }
    }
    Err(last)
}

/// Asks PnP to eject the device node, the same request the tray icon sends.
fn request_eject_once(node: u32) -> Result<(), String> {
    let mut veto = PNP_VETO_TYPE(0);
    let mut name = [0u16; 260];
    // SAFETY: both out-parameters point at stack buffers owned by this frame and
    // sized as the API expects (a veto code and a 260-character name).
    let status =
        unsafe { CM_Request_Device_EjectW(node, Some(addr_of_mut!(veto)), Some(&mut name[..]), 0) };
    if status == CR_SUCCESS {
        return Ok(());
    }
    let reason = String::from_utf16_lossy(&name);
    let reason = reason.trim_end_matches('\0').trim();
    Err(if reason.is_empty() {
        format!("Windows refused the eject request (code {}, veto {})", status.0, veto.0)
    } else {
        format!("Windows refused the eject request: {reason} (veto {})", veto.0)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn failed_lock_never_releases_media_or_dismounts() {
        for action in [IOCTL_STORAGE_EJECT_MEDIA, FSCTL_DISMOUNT_VOLUME] {
            let mut sent = Vec::new();
            let result = lock_then_release(action, |code| {
                sent.push(code);
                Err("busy".into())
            });
            assert!(result.unwrap_err().contains("busy"));
            assert_eq!(sent, [FSCTL_LOCK_VOLUME]);
            sent.clear();
            lock_then_release(action, |code| {
                sent.push(code);
                Ok(())
            })
            .unwrap();
            assert_eq!(sent, [FSCTL_LOCK_VOLUME, action]);
        }
    }

    /// What a stick on this machine actually reports: the interface path is the
    /// instance path with `#` separators plus the interface class GUID.
    #[test]
    fn interface_paths_become_instance_ids() {
        let interface = concat!(
            r"\\?\usbstor#disk&ven_sandisk&prod_extreme_pro&rev_0#11311678ec53&0",
            "#{53f56307-b6bf-11d0-94f2-00a0c91efb8b}",
        );
        assert_eq!(
            instance_id(interface).as_deref(),
            Some(r"usbstor\disk&ven_sandisk&prod_extreme_pro&rev_0\11311678ec53&0")
        );
        assert_eq!(
            instance_id(r"\\?\SD#VID_02d0&PID_0001#5&1a2b#{53f56307-0}").as_deref(),
            Some(r"SD\VID_02d0&PID_0001\5&1a2b")
        );
        assert_eq!(instance_id(r"usbstor#disk#1"), None);
        assert_eq!(instance_id(r"\\?\"), None);
    }

    /// Only storage enumerators a user may unplug count; the system disk does not
    /// on its enumerator alone.
    #[test]
    fn only_removable_enumerators_are_storage() {
        assert!(is_storage(r"USBSTOR\disk&ven_kingston\0123"));
        assert!(is_storage(r"SD\VID_02d0&PID_0001\5&1a2b"));
        assert!(is_storage(r"MMC\VID_02d0&PID_0002\5&1a2b"));
        assert!(!is_storage(r"SCSI\disk&ven_nvme&prod_ssd\4&1a2b"));
        assert!(!is_storage(r"USB\ROOT_HUB30\4&2b1c3d4e&0&0"));
    }

    /// A UASP enclosure reports itself as SCSI, but a USB device above it makes
    /// it removable. The internal disk, whose ancestors are not USB, does not.
    #[test]
    fn scsi_disks_behind_usb_are_removable() {
        let enclosure = r"SCSI\Disk&Ven_Samsung&Prod_Portable_SSD\5&1a2b";
        let usb = r"USB\VID_04E8&PID_60A1\1234";
        let internal = r"SCSI\Disk&Ven_Samsung&Prod_990_PRO\4&1a2b";
        assert!(is_usb_attached_disk(enclosure, &[usb.to_string()]));
        // The USB device is not always the direct parent.
        assert!(is_usb_attached_disk(
            enclosure,
            &[r"USB\ROOT_HUB30\4&88&0".to_string(), usb.to_string()],
        ));
        assert!(!is_usb_attached_disk(enclosure, &[]));
        assert!(!is_usb_attached_disk(
            internal,
            &[r"PCIROOT(0)#PCI(0103)#ATA(00)".to_string()],
        ));
        assert!(!is_usb_attached_disk(
            enclosure,
            &[r"USB\VID_05E3&PID_0610&CLASS_09\6&1a2b".to_string()],
        ));
    }

    /// The USB device above a stick may be removed; the hub hosting it may not.
    /// Manual probe: eject a real stick once and report how it ended.
    #[test]
    #[ignore = "ejects a real volume"]
    fn probe_eject_once() {
        let letter = std::env::var("FLY_PROBE_LETTER")
            .unwrap_or_else(|_| "F".into())
            .chars()
            .next()
            .expect("a drive letter");
        let started = std::time::Instant::now();
        println!("eject={:?} after {:?}", eject_volume(letter, false), started.elapsed());
        println!("still present={}", present(letter));
    }

    #[test]
    fn usb_devices_are_told_apart_from_hubs() {
        assert!(is_usb_device(r"USB\VID_0781&PID_5588\11311678EC53"));
        assert!(!is_usb_device(r"USB\ROOT_HUB30\4&28A4AA88&0&0"));
        assert!(!is_usb_device(r"USB\VID_05E3&PID_0610&CLASS_09\6&1a2b"));
        assert!(!is_usb_device(r"USBSTOR\disk&ven_sandisk\1131"));
    }
}
