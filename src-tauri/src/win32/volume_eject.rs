//! One verified removal request. Driver refusal, unknown completion, identity
//! changes and concurrent operations never authorize a stronger fallback.

use std::{
    ffi::c_void,
    mem::{offset_of, size_of},
    ptr::addr_of_mut,
    time::{Duration, Instant},
};

use windows::{
    core::PCWSTR,
    Win32::{
        Devices::DeviceAndDriverInstallation::{
            CM_Get_Device_IDW, CM_Get_Device_Interface_ListW, CM_Get_Device_Interface_List_SizeW,
            CM_Get_Parent, CM_Locate_DevNodeW, CM_Request_Device_EjectW,
            CM_GET_DEVICE_INTERFACE_LIST_PRESENT, CM_LOCATE_DEVNODE_NORMAL, CR_NO_SUCH_DEVNODE,
            CR_SUCCESS, PNP_VETO_TYPE,
        },
        Foundation::{CloseHandle, ERROR_NO_MEDIA_IN_DRIVE, GENERIC_READ, GENERIC_WRITE, HANDLE},
        Storage::FileSystem::{
            CreateFileW, GetLogicalDrives, GetVolumePathNamesForVolumeNameW,
            IOCTL_VOLUME_GET_VOLUME_DISK_EXTENTS, PARTITION_BASIC_DATA_GUID,
            FILE_ATTRIBUTE_NORMAL, FILE_SHARE_READ, FILE_SHARE_WRITE,
            OPEN_EXISTING,
        },
        System::{
            IO::DeviceIoControl,
            Ioctl::{
                IOCTL_STORAGE_CHECK_VERIFY2, FSCTL_LOCK_VOLUME, GUID_DEVINTERFACE_DISK,
                IOCTL_STORAGE_EJECT_MEDIA, IOCTL_STORAGE_GET_DEVICE_NUMBER, IOCTL_STORAGE_MEDIA_REMOVAL,
                PREVENT_MEDIA_REMOVAL, STORAGE_DEVICE_NUMBER, IOCTL_DISK_GET_DRIVE_LAYOUT_EX,
                DISK_EXTENT, VOLUME_DISK_EXTENTS, DRIVE_LAYOUT_INFORMATION_EX, PARTITION_INFORMATION_EX,
                PARTITION_STYLE_GPT, PARTITION_STYLE_MBR,
            },
        },
    },
};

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

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct EjectIdentity {
    letter: char,
    mount: String,
    disk: u32,
    partition: u32,
    device_type: u32,
    instance: String,
    node: u32,
}

impl EjectIdentity {
    pub(crate) fn key(&self) -> String {
        use sha2::{Digest, Sha256};
        let identity = format!("{}:{}:{}:{}:{}", self.instance, self.node,
            self.device_type, self.disk, self.partition);
        format!("{:x}", Sha256::digest(identity.as_bytes()))
    }

    fn matches(&self, number: &STORAGE_DEVICE_NUMBER) -> bool {
        self.device_type == number.DeviceType && self.disk == number.DeviceNumber
            && self.partition == number.PartitionNumber
    }
}

const UNKNOWN: &str = "Windows could not verify removal. Do not unplug the device.";
const CHANGED: &str = "The device or its mount changed. Do not unplug it.";

pub(crate) fn identify(letter: char, mount: &str) -> Result<EjectIdentity, String> {
    if super::volume::mount_key(letter).as_deref() != Some(mount) { return Err(CHANGED.into()); }
    let number = device_number(&format!(r"\\.\{letter}:")).ok_or(UNKNOWN)?;
    let node = storage_node(&number)?;
    let instance = device_id(node);
    if instance.is_empty() || super::volume::mount_key(letter).as_deref() != Some(mount) {
        return Err(CHANGED.into());
    }
    Ok(EjectIdentity {
        letter, mount: mount.into(), node, instance,
        disk: number.DeviceNumber, partition: number.PartitionNumber, device_type: number.DeviceType,
    })
}

pub(crate) const SYSTEM_REMOVAL: &str = "DISK_REMOVE_WITH_WINDOWS";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Partition {
    number: u32,
    start: i64,
    length: i64,
}

// The device node affects the entire disk. One letter alone says nothing
// about offline partitions, volumes without a letter, or directory mounts.
fn isolated_scope(
    root: &[u16], mounts: Option<&[u16]>, extent: Option<Partition>, layout: Option<&[Partition]>,
) -> bool {
    let (Some(paths), Some(selected), Some([only])) = (mounts, extent, layout) else { return false };
    selected.number != 0 && selected.start > 0 && selected.length > 0 && selected == *only
        && paths.strip_suffix(&[0]) == Some(root) && root.last() == Some(&0)
}

fn query<'a>(handle: &DeviceHandle, code: u32, buffer: &'a mut [u8]) -> Option<&'a [u8]> {
    let mut bytes = 0;
    // SAFETY: both queries have no input, the output is a bounded byte slice
    // and no typed reference is taken to an untrusted driver response.
    unsafe {
        DeviceIoControl(handle.0, code, None, 0, Some(buffer.as_mut_ptr().cast()),
            buffer.len() as u32, Some(&mut bytes), None)
    }.ok()?;
    buffer.get(..bytes as usize)
}

fn field<const N: usize>(bytes: &[u8], offset: usize) -> Option<[u8; N]> {
    bytes.get(offset..offset.checked_add(N)?)?.try_into().ok()
}

fn selected_extent(bytes: &[u8], disk: u32, number: u32) -> Option<Partition> {
    if bytes.len() != size_of::<VOLUME_DISK_EXTENTS>()
        || u32::from_le_bytes(field(bytes, offset_of!(VOLUME_DISK_EXTENTS, NumberOfDiskExtents))?) != 1
    { return None; }
    let item = bytes.get(offset_of!(VOLUME_DISK_EXTENTS, Extents)..)?;
    if u32::from_le_bytes(field(item, offset_of!(DISK_EXTENT, DiskNumber))?) != disk { return None; }
    Some(Partition {
        number,
        start: i64::from_le_bytes(field(item, offset_of!(DISK_EXTENT, StartingOffset))?),
        length: i64::from_le_bytes(field(item, offset_of!(DISK_EXTENT, ExtentLength))?),
    })
}

// Only a basic single-partition disk is supported. MBR reports four entries,
// including unused slots. A larger, dynamic, raw or incomplete layout is unsafe.
fn partitions(bytes: &[u8]) -> Option<Vec<Partition>> {
    use self::{DRIVE_LAYOUT_INFORMATION_EX as Layout, PARTITION_INFORMATION_EX as Entry};
    let style = i32::from_le_bytes(field(bytes, offset_of!(Layout, PartitionStyle))?);
    let count = u32::from_le_bytes(field(bytes, offset_of!(Layout, PartitionCount))?) as usize;
    let mbr = style == PARTITION_STYLE_MBR.0;
    if !(mbr && count == 4 || style == PARTITION_STYLE_GPT.0 && count == 1) { return None; }
    let entries = bytes.get(offset_of!(Layout, PartitionEntry)..)?;
    if entries.len() != count * size_of::<Entry>() { return None; }
    let mut found = Vec::new();
    for item in entries.chunks_exact(size_of::<Entry>()) {
        let part = Partition {
            number: u32::from_le_bytes(field(item, offset_of!(Entry, PartitionNumber))?),
            start: i64::from_le_bytes(field(item, offset_of!(Entry, StartingOffset))?),
            length: i64::from_le_bytes(field(item, offset_of!(Entry, PartitionLength))?),
        };
        let data = item.get(offset_of!(Entry, Anonymous)..)?;
        if mbr && data[0] == 0 && part.number == 0 && part.start == 0 && part.length == 0 { continue; }
        if i32::from_le_bytes(field(item, offset_of!(Entry, PartitionStyle))?) != style
            || item[offset_of!(Entry, IsServicePartition)] != 0
        { return None; }
        if mbr {
            if !matches!(data[0], 1 | 4 | 6 | 7 | 11 | 12 | 14) { return None; }
        } else {
            let kind = windows::core::GUID::from_values(
                u32::from_le_bytes(field(data, 0)?), u16::from_le_bytes(field(data, 4)?),
                u16::from_le_bytes(field(data, 6)?), field(data, 8)?,
            );
            if kind != PARTITION_BASIC_DATA_GUID { return None; }
        }
        found.push(part);
    }
    Some(found)
}

fn check_scope(identity: &EjectIdentity) -> Option<bool> {
    let volume = open_volume(identity.letter, 0).ok()?;
    if !identity.matches(&number_of(&volume)?) { return None; }
    let mut interfaces = disk_interfaces().ok()?.into_iter().filter(|path| {
        instance_id(path).is_some_and(|id| id.eq_ignore_ascii_case(&identity.instance))
    });
    let disk = open_path(&interfaces.next()?, 0).ok()?;
    let number = number_of(&disk)?;
    if interfaces.next().is_some() || number.DeviceType != identity.device_type
        || number.DeviceNumber != identity.disk { return None; }
    let mut extents = [0; size_of::<VOLUME_DISK_EXTENTS>()];
    let extent = selected_extent(query(&volume, IOCTL_VOLUME_GET_VOLUME_DISK_EXTENTS, &mut extents)?,
        identity.disk, identity.partition);
    let mut layout = [0; size_of::<DRIVE_LAYOUT_INFORMATION_EX>() + 3 * size_of::<PARTITION_INFORMATION_EX>()];
    let parts = partitions(query(&disk, IOCTL_DISK_GET_DRIVE_LAYOUT_EX, &mut layout)?);
    let name = wide(&super::volume::volume_name(identity.letter)?);
    let mut paths = [0u16; 32];
    let mut length = 0;
    // SAFETY: terminated GUID and bounded MULTI_SZ output stay live. Even a
    // single additional mount or an insufficient buffer must refuse removal.
    unsafe { GetVolumePathNamesForVolumeNameW(PCWSTR(name.as_ptr()), Some(&mut paths), &mut length) }.ok()?;
    let root = wide(&format!("{}:\\", identity.letter));
    Some(isolated_scope(&root, paths.get(..length as usize), extent, parts.as_deref())
        && super::volume::mount_key(identity.letter).as_deref() == Some(identity.mount.as_str()))
}

pub(crate) fn eject_volume(identity: &EjectIdentity, keep_reader: bool) -> Result<(), String> {
    let letter = identity.letter;
    if identify(letter, &identity.mount).as_ref().ok() != Some(identity)
        || check_scope(identity) != Some(true)
    {
        return Err(SYSTEM_REMOVAL.into());
    }
    if keep_reader {
        let handle = open_volume(letter, GENERIC_READ.0 | GENERIC_WRITE.0)?;
        if !identity.matches(&number_of(&handle).ok_or(UNKNOWN)?) { return Err(CHANGED.into()); }
        release_card(|code| {
            if super::volume::mount_key(letter).as_ref() != Some(&identity.mount)
                || !device_id(identity.node).eq_ignore_ascii_case(&identity.instance)
                || !identity.matches(&number_of(&handle).ok_or(UNKNOWN)?)
            {
                return Err(CHANGED.to_string());
            }
            if code == IOCTL_STORAGE_MEDIA_REMOVAL {
                control_media(&handle, &PREVENT_MEDIA_REMOVAL { PreventMediaRemoval: false })
            } else {
                control(&handle, code)
            }.map_err(|error| error.to_string())
        })?;
        return settle(|| match control(&handle, IOCTL_STORAGE_CHECK_VERIFY2) {
            Ok(()) => Presence::Present,
            Err(e) if e.code() == ERROR_NO_MEDIA_IN_DRIVE.to_hresult() => Presence::Removed,
            Err(_) => Presence::Unknown,
        });
    }
    // No automatic retries, parent USB device requests, forced dismounts or
    // raw sector reads. A veto ends this operation.
    if locate(&identity.instance).ok() != Some(identity.node) { return Err(SYSTEM_REMOVAL.into()); }
    request_eject_once(identity.node)?;
    settle(|| {
        // SAFETY: parameterless query; zero means an unknown result.
        let drives = unsafe { GetLogicalDrives() };
        let Ok(interfaces) = disk_interfaces() else { return Presence::Unknown };
        let mut found = false;
        for path in interfaces {
            let Some(id) = instance_id(&path) else { return Presence::Unknown };
            found |= id.eq_ignore_ascii_case(&identity.instance);
        }
        let id = wide(&identity.instance);
        let mut current = 0;
        // SAFETY: the terminated instance ID and writable node output are local to this call.
        let status = unsafe { CM_Locate_DevNodeW(&mut current, PCWSTR(id.as_ptr()), CM_LOCATE_DEVNODE_NORMAL) };
        if status != CR_SUCCESS && status != CR_NO_SUCH_DEVNODE {
            return Presence::Unknown;
        }
        removal_state(drives, 1 << (letter as u8 - b'A'), found || status == CR_SUCCESS)
    })
}

#[derive(Debug, Eq, PartialEq)]
enum Presence { Present, Removed, Unknown }

fn removal_state(mask: u32, bit: u32, instance_present: bool) -> Presence {
    if mask == 0 { Presence::Unknown }
    else if mask & bit != 0 || instance_present { Presence::Present }
    else { Presence::Removed }
}

fn settle(mut query: impl FnMut() -> Presence) -> Result<(), String> {
    let deadline = Instant::now() + REMOVAL_TIMEOUT;
    loop {
        match query() {
            Presence::Removed => return Ok(()),
            Presence::Unknown => return Err(UNKNOWN.into()),
            Presence::Present if Instant::now() >= deadline =>
                return Err("The device is still connected. Do not unplug it.".into()),
            Presence::Present => std::thread::sleep(REMOVAL_POLL),
        }
    }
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
    let mut returned = 0u32;
    // SAFETY: none of these codes takes an input or output buffer, and the handle
    // is owned by the guard and still open here.
    unsafe { DeviceIoControl(handle.0, code, None, 0, None, 0, Some(&mut returned), None) }
}

/// `IOCTL_STORAGE_MEDIA_REMOVAL`, the one code that reads a struct.
fn control_media(handle: &DeviceHandle, allow_out: &PREVENT_MEDIA_REMOVAL) -> windows::core::Result<()> {
    let mut returned = 0u32;
    // SAFETY: `allow_out` outlives the call and its size is what the code expects.
    unsafe {
        DeviceIoControl(
            handle.0,
            IOCTL_STORAGE_MEDIA_REMOVAL,
            Some(allow_out as *const PREVENT_MEDIA_REMOVAL as *const c_void),
            size_of::<PREVENT_MEDIA_REMOVAL>() as u32,
            None,
            0,
            Some(&mut returned),
            None,
        )
    }
}

fn release_card(mut send: impl FnMut(u32) -> Result<(), String>) -> Result<(), String> {
    send(FSCTL_LOCK_VOLUME).map_err(|e| format!("Cannot lock the volume: {e}"))?;
    send(IOCTL_STORAGE_MEDIA_REMOVAL).map_err(|e| format!("Media release refused: {e}"))?;
    send(IOCTL_STORAGE_EJECT_MEDIA).map_err(|e| format!("Card ejection failed: {e}"))
}

/// The storage device number a volume or a disk reports.
///
/// Nothing is requested in the access mask: both codes below are `FILE_ANY_ACCESS`,
/// and asking for read rights on a raw disk needs administrator rights.
fn device_number(path: &str) -> Option<STORAGE_DEVICE_NUMBER> {
    let handle = open_path(path, 0).ok()?;
    number_of(&handle)
}

fn number_of(handle: &DeviceHandle) -> Option<STORAGE_DEVICE_NUMBER> {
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
    (returned as usize == size_of::<STORAGE_DEVICE_NUMBER>()).then_some(number)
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
fn storage_node(target: &STORAGE_DEVICE_NUMBER) -> Result<u32, String> {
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
        if disk.is_none_or(|disk| disk.DeviceType != target.DeviceType || disk.DeviceNumber != target.DeviceNumber)
            || !device_id(node).eq_ignore_ascii_case(&id)
        {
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
    fn only_one_verified_partition_and_mount_can_reach_removal() {
        let root = [1, 0];
        let single = [1, 0, 0];
        let selected = Partition { number: 1, start: 1024, length: 2048 };
        let hidden = Partition { number: 2, start: 3072, length: 2048 };
        let one = [selected];
        let valid = |paths: Option<&[u16]>, layout: Option<&[Partition]>| {
            isolated_scope(&root, paths, Some(selected), layout)
        };
        assert!(valid(Some(&single), Some(&one)));
        for mounts in [None, Some(&[0, 0][..]), Some(&[1, 0]), Some(&[2, 0, 0]), Some(&[1, 0, 2, 3, 0, 0])] {
            assert!(!valid(mounts, Some(&one)));
        }
        assert!(!valid(Some(&single), None));
        assert!(!valid(Some(&single), Some(&[])));
        assert!(!valid(Some(&single), Some(&[hidden])));
        assert!(!valid(Some(&single), Some(&[selected, hidden])));
        assert!(!isolated_scope(&root, Some(&single), None, Some(&one)));
    }

    #[test]
    fn layout_rejects_truncated_and_dynamic_data_and_exposes_unlettered_partitions() {
        let offset = offset_of!(DRIVE_LAYOUT_INFORMATION_EX, PartitionEntry);
        let stride = size_of::<PARTITION_INFORMATION_EX>();
        let mut layout = vec![0u8; offset + 4 * stride];
        layout[offset_of!(DRIVE_LAYOUT_INFORMATION_EX, PartitionCount)] = 4;
        let number = offset + offset_of!(PARTITION_INFORMATION_EX, PartitionNumber);
        let kind = offset + offset_of!(PARTITION_INFORMATION_EX, Anonymous);
        layout[number] = 1;
        layout[kind] = 7;
        assert_eq!(partitions(&layout).unwrap().len(), 1);
        assert!(partitions(&layout[..layout.len() - 1]).is_none());
        layout[number + stride] = 2;
        layout[kind + stride] = 7;
        assert_eq!(partitions(&layout).unwrap().len(), 2);
        layout[kind + stride] = 0x42;
        assert!(partitions(&layout).is_none());
    }

    #[test]
    fn card_release_stops_at_the_first_refusal() {
        let sequence = [FSCTL_LOCK_VOLUME, IOCTL_STORAGE_MEDIA_REMOVAL, IOCTL_STORAGE_EJECT_MEDIA];
        for failure in 0..sequence.len() {
            let mut sent = Vec::new();
            assert!(release_card(|code| {
                sent.push(code);
                if sent.len() > failure { Err("busy".into()) } else { Ok(()) }
            }).is_err());
            assert_eq!(sent, sequence[..=failure]);
        }
    }

    #[test]
    fn unknown_removal_and_reused_letters_never_report_success() {
        assert_eq!(removal_state(0, 2, false), Presence::Unknown);
        assert_eq!(removal_state(3, 2, false), Presence::Present);
        assert_eq!(removal_state(1, 2, true), Presence::Present);
        assert_eq!(removal_state(1, 2, false), Presence::Removed);
        assert!(settle(|| Presence::Unknown).is_err());
        assert!(settle(|| Presence::Removed).is_ok());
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
    #[test]
    fn usb_devices_are_told_apart_from_hubs() {
        assert!(is_usb_device(r"USB\VID_0781&PID_5588\11311678EC53"));
        assert!(!is_usb_device(r"USB\ROOT_HUB30\4&28A4AA88&0&0"));
        assert!(!is_usb_device(r"USB\VID_05E3&PID_0610&CLASS_09\6&1a2b"));
        assert!(!is_usb_device(r"USBSTOR\disk&ven_sandisk\1131"));
    }
}
