//! Safe removal for one external volume.
//!
//! Two different jobs hide behind "eject":
//!
//! * a card slot keeps its device — only the media leaves;
//! * a stick or a USB disk has to disappear entirely, which is a PnP removal of
//!   the storage devnode.
//!
//! Order matters for the second case. Windows' own safe removal dismounts the
//! volume first and sends the PnP eject afterwards. Dismounting after — or not at
//! all — lets PnP remove the parent while the volume is still mounted; the drive
//! letter then survives in a "the device is not ready" state, Explorer keeps a
//! zero-capacity icon, and every read fails with `ERROR_NOT_READY` (os error 21)
//! until the stick is replugged.

use std::ffi::c_void;
use std::iter::once;
use windows::core::PCWSTR;
use windows::Win32::{
    Devices::DeviceAndDriverInstallation::{
        CM_Get_Device_ID_ListW, CM_Get_Device_ID_List_SizeW, CM_Get_Device_IDW,
        CM_Get_DevNode_Registry_PropertyW, CM_Get_Parent, CM_Locate_DevNodeW,
        CM_Request_Device_EjectW, CM_DEVCAP_EJECTSUPPORTED, CM_DEVCAP_REMOVABLE,
        CM_DRP_CAPABILITIES, CM_GETIDLIST_FILTER_PRESENT, CM_LOCATE_DEVNODE_NORMAL, CR_SUCCESS,
        PNP_VETO_TYPE,
    },
    Foundation::{CloseHandle, GENERIC_READ, GENERIC_WRITE, HANDLE},
    Storage::FileSystem::{
        CreateFileW, GetVolumeNameForVolumeMountPointW, ReadFile, FILE_ATTRIBUTE_NORMAL,
        FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING,
    },
    System::{
        IO::DeviceIoControl,
        Ioctl::{
            FSCTL_DISMOUNT_VOLUME, FSCTL_LOCK_VOLUME, IOCTL_STORAGE_EJECT_MEDIA,
            IOCTL_STORAGE_MEDIA_REMOVAL, PREVENT_MEDIA_REMOVAL,
        },
    },
};

/// Volume → disk → USB node is three hops; a couple of extra steps keep hubs
/// and composite devices working without walking into the whole machine.
const MAX_ANCESTORS: usize = 8;

/// A refused eject usually means another process still holds a handle and lets
/// go a moment later, so the request is worth repeating.
const EJECT_ATTEMPTS: usize = 3;

const RETRY_PAUSE: std::time::Duration = std::time::Duration::from_millis(200);

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(once(0)).collect()
}

/// Ejects the volume mounted at `letter` (for example `E`).
///
/// `keep_reader` is set for a card slot: the reader must stay connected so the
/// next card is seen, which is why only the media is released.
pub(crate) fn eject(letter: char, keep_reader: bool) -> Result<(), String> {
    if keep_reader {
        // A card that refuses to leave is still a usable volume; undo the
        // half-release rather than leaving it unreadable.
        return media_eject(letter).inspect_err(|_| {
            let _ = remount(letter);
        });
    }
    let released = dismount(letter);
    match removable_node(letter).and_then(request_eject) {
        Ok(()) => Ok(()),
        // Last resort: ask the drive to drop its media. On a stick that is a
        // surprise removal, which still beats a stranded drive letter.
        Err(tree) => match media_eject(letter) {
            Ok(()) => Ok(()),
            Err(media) => {
                let _ = remount(letter);
                Err(match released {
                    Err(reason) => format!("{media} — {tree} — {reason}"),
                    Ok(()) => format!("{media} — {tree}"),
                })
            }
        },
    }
}

/// `\\?\Volume{...}\` → `Volume{...}`.
fn volume_name(text: &str) -> String {
    text.trim_end_matches('\0')
        .trim_start_matches(r"\\?\")
        .trim_end_matches('\\')
        .to_string()
}

/// Device instance ID of the volume mounted at `letter`.
fn volume_guid(letter: char) -> Result<String, String> {
    let mount = wide(&format!("{letter}:\\"));
    let mut buffer = [0u16; 64];
    // SAFETY: the mount point is NUL-terminated and the output buffer is owned
    // by this frame, which outlives the call.
    unsafe { GetVolumeNameForVolumeMountPointW(PCWSTR(mount.as_ptr()), &mut buffer) }
        .map_err(|error| format!("Cannot resolve the volume name: {error}"))?;
    Ok(volume_name(&String::from_utf16_lossy(&buffer)))
}

/// Opens `\\.\X:` for the control codes below.
fn open_volume(letter: char, access: u32) -> Result<HANDLE, String> {
    let path = wide(&format!(r"\\.\{letter}:"));
    // SAFETY: `path` is NUL-terminated and only borrowed for the call; the handle
    // is closed by the caller.
    unsafe {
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
    .map_err(|error| format!("Cannot access the device: {error}"))
}

/// A control code that needs no buffers.
fn control(handle: HANDLE, code: u32) -> windows::core::Result<()> {
    // SAFETY: none of these codes takes an input or output buffer, and the handle
    // was opened by `open_volume` and is still open here.
    unsafe { DeviceIoControl(handle, code, None, 0, None, 0, None, None) }
}

/// `IOCTL_STORAGE_MEDIA_REMOVAL`, the one code that reads a struct.
fn control_media(handle: HANDLE, allow_out: &PREVENT_MEDIA_REMOVAL) -> windows::core::Result<()> {
    // SAFETY: `allow_out` outlives the call and its size is what the code expects.
    unsafe {
        DeviceIoControl(
            handle,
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

/// Releases the volume so PnP may remove its device: unlock the media, lock the
/// volume, dismount it, then let go of the handle — PnP refuses the eject while
/// this process still holds one.
///
/// Every step is best effort; drivers that do not need them reject them, and a
/// locked, dismounted volume is exactly what the eject request wants.
fn dismount(letter: char) -> Result<(), String> {
    let handle = open_volume(letter, GENERIC_READ.0 | GENERIC_WRITE.0)?;
    let allow_out = PREVENT_MEDIA_REMOVAL { PreventMediaRemoval: false };
    let _ = control_media(handle, &allow_out);
    let _ = control(handle, FSCTL_LOCK_VOLUME);
    let result = control(handle, FSCTL_DISMOUNT_VOLUME);
    // SAFETY: opened above, closed exactly once here.
    let _ = unsafe { CloseHandle(handle) };
    result.map_err(|error| format!("The volume could not be released: {error}"))
}

/// Asks the drive to release its media, which is the whole job for a card slot.
fn media_eject(letter: char) -> Result<(), String> {
    let handle = open_volume(letter, GENERIC_READ.0 | GENERIC_WRITE.0)?;
    let allow_out = PREVENT_MEDIA_REMOVAL { PreventMediaRemoval: false };
    let _ = control_media(handle, &allow_out);
    let _ = control(handle, FSCTL_LOCK_VOLUME);
    let result = control(handle, IOCTL_STORAGE_EJECT_MEDIA);
    // SAFETY: opened above, closed exactly once here.
    let _ = unsafe { CloseHandle(handle) };
    result.map_err(|error| format!("The device could not be ejected: {error}"))
}

/// Best effort recovery: a fresh mount request wakes a volume that an earlier
/// failed attempt left dismounted, instead of it answering "not ready" until the
/// next replug.
fn remount(letter: char) -> Result<(), String> {
    let handle = open_volume(letter, GENERIC_READ.0)?;
    let mut sector = [0u8; 512];
    let mut read = 0u32;
    // SAFETY: the buffer is one sector, the size a volume read expects.
    let result = unsafe { ReadFile(handle, Some(&mut sector), Some(&mut read), None) };
    // SAFETY: opened above, closed exactly once here.
    let _ = unsafe { CloseHandle(handle) };
    result.map_err(|error| format!("The volume could not be restored: {error}"))
}

/// The closest ancestor of the volume that reports itself as removable.
fn removable_node(letter: char) -> Result<u32, String> {
    let needle = volume_guid(letter)?.to_lowercase();
    let mut size = 0u32;
    // SAFETY: only the output size pointer is written; no buffers are involved.
    if unsafe { CM_Get_Device_ID_List_SizeW(&mut size, PCWSTR::null(), CM_GETIDLIST_FILTER_PRESENT) }
        != CR_SUCCESS
        || size == 0
    {
        return Err("Windows could not list the connected devices".to_string());
    }
    let mut buffer = vec![0u16; size as usize];
    // SAFETY: `buffer` is exactly `size` UTF-16 units, as the sizing call asked.
    if unsafe { CM_Get_Device_ID_ListW(PCWSTR::null(), &mut buffer, CM_GETIDLIST_FILTER_PRESENT) }
        != CR_SUCCESS
    {
        return Err("Windows could not list the connected devices".to_string());
    }
    let id = buffer
        .split(|unit| *unit == 0)
        .filter(|part| !part.is_empty())
        .map(String::from_utf16_lossy)
        .find(|id| id.to_lowercase().contains(&needle))
        .ok_or_else(|| "This volume is not exposed by a removable device".to_string())?;

    let id_wide = wide(&id);
    let mut volume_node = 0u32;
    // SAFETY: the device ID is NUL-terminated and outlives the call.
    if unsafe {
        CM_Locate_DevNodeW(&mut volume_node, PCWSTR(id_wide.as_ptr()), CM_LOCATE_DEVNODE_NORMAL)
    } != CR_SUCCESS
    {
        return Err("Windows could not open the device node of this volume".to_string());
    }
    // Ejecting the volume node itself only drops the mount point and leaves the
    // device behind, so start one hop up: the storage devnode is what must go.
    let mut node = 0u32;
    // SAFETY: `node` is a single out-parameter owned by this frame.
    if unsafe { CM_Get_Parent(&mut node, volume_node, 0) } != CR_SUCCESS {
        return Err("Windows could not find the device behind this volume".to_string());
    }
    for _ in 0..MAX_ANCESTORS {
        // A hub is "removable" too. Ejecting one would drop every device behind
        // it, so stop before ever reaching that far up the tree.
        if is_removable(node) && !is_hub(node) {
            return Ok(node);
        }
        let mut parent = 0u32;
        // SAFETY: `parent` is a single out-parameter owned by this frame.
        if unsafe { CM_Get_Parent(&mut parent, node, 0) } != CR_SUCCESS {
            break;
        }
        node = parent;
    }
    Err("This device does not report itself as removable".to_string())
}

/// Device instance ID of `node`, or an empty string when it cannot be read.
fn device_id(node: u32) -> String {
    let mut buffer = [0u16; 512];
    // SAFETY: the buffer is owned by this frame and sized in UTF-16 units.
    if unsafe { CM_Get_Device_IDW(node, &mut buffer, 0) } != CR_SUCCESS {
        return String::new();
    }
    String::from_utf16_lossy(&buffer)
        .trim_end_matches('\0')
        .to_string()
}

/// Whether `node` is a USB root hub rather than a storage device.
fn is_hub(node: u32) -> bool {
    device_id(node).to_uppercase().starts_with("USB\\ROOT_HUB")
}

/// Whether the devnode advertises removable media or eject support.
fn is_removable(node: u32) -> bool {
    let mut capabilities = 0u32;
    let mut length = std::mem::size_of::<u32>() as u32;
    // SAFETY: `capabilities` is a `u32` and `length` is exactly its size, so the
    // call writes at most four bytes into it.
    let status = unsafe {
        CM_Get_DevNode_Registry_PropertyW(
            node,
            CM_DRP_CAPABILITIES,
            None,
            Some((&mut capabilities as *mut u32).cast::<c_void>()),
            &mut length,
            0,
        )
    };
    status == CR_SUCCESS
        && capabilities & (CM_DEVCAP_EJECTSUPPORTED.0 | CM_DEVCAP_REMOVABLE.0) != 0
}

/// Repeated PnP eject: the request the tray icon sends.
fn request_eject(node: u32) -> Result<(), String> {
    let mut last = String::new();
    for attempt in 0..EJECT_ATTEMPTS {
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
        unsafe { CM_Request_Device_EjectW(node, Some(&mut veto as *mut _), Some(&mut name[..]), 0) };
    if status == CR_SUCCESS {
        return Ok(());
    }
    let reason = String::from_utf16_lossy(&name);
    let reason = reason.trim_end_matches('\0').trim();
    Err(if reason.is_empty() {
        format!("Windows refused the eject request (code {})", status.0)
    } else {
        format!("Windows refused the eject request: {reason}")
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn volume_names_lose_the_device_prefix_and_trailing_slash() {
        assert_eq!(volume_name(r"\\?\Volume{1a2b3c}\"), "Volume{1a2b3c}");
        assert_eq!(volume_name("Volume{1a2b3c}"), "Volume{1a2b3c}");
        assert_eq!(volume_name("\\??\\Volume{1a2b3c}\0"), "\\??\\Volume{1a2b3c}");
    }
}
