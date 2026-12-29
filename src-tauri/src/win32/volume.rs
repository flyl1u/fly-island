//! Volume discovery and the per-volume facts the shell reports.
//!
//! One `DeviceIoControl` round trip answers "is this USB / SD / MMC" and "does the
//! media come out", which `GetDriveTypeW` alone cannot tell for a USB hard drive
//! (Windows reports those as `DRIVE_FIXED`).

use std::{
    iter::once,
    sync::atomic::{AtomicU64, Ordering},
    mem::size_of,
    ptr::{self, addr_of, addr_of_mut},
};

use windows::{
    core::PCWSTR,
    Win32::{
        Foundation::{CloseHandle, GENERIC_READ, HANDLE},
        Storage::FileSystem::{
            CreateFileW, GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDrives,
            GetVolumeInformationW, GetVolumeNameForVolumeMountPointW, FILE_ATTRIBUTE_NORMAL, FILE_SHARE_READ, FILE_SHARE_WRITE,
            OPEN_EXISTING,
        },
        System::{
            IO::DeviceIoControl,
            Ioctl::{
                PropertyStandardQuery, StorageDeviceProperty, IOCTL_STORAGE_QUERY_PROPERTY,
                STORAGE_DESCRIPTOR_HEADER, STORAGE_DEVICE_DESCRIPTOR, STORAGE_PROPERTY_QUERY,
            },
        },
    },
};

/// The descriptor is a few hundred bytes; anything bigger is a driver bug or a
/// truncated reply, and is refused rather than allocated.
const MAX_DESCRIPTOR_BYTES: usize = 64 * 1024;
/// `GetVolumeInformationW` writes at most 32 characters for a volume label.
const MAX_LABEL_UNITS: usize = 256;

/// What one mounted volume reports about itself.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct VolumeFacts {
    pub letter: char,
    pub mount: String,
    pub label: String,
    pub serial: u32,
    /// File system name reported by `GetVolumeInformationW`, e.g. `NTFS`.
    pub file_system: String,
    pub total_bytes: u64,
    pub free_bytes: u64,
    /// One of the `DRIVE_*` values from `GetDriveTypeW`.
    pub drive_type: u32,
    /// Bus type from the storage descriptor, when the device answers.
    pub bus: Option<i32>,
    /// The device says its media can be taken out.
    pub removable_media: bool,
}

/// A device handle that closes itself, so no call path can leak it.
struct DeviceHandle(HANDLE);

impl Drop for DeviceHandle {
    fn drop(&mut self) {
        // SAFETY: `open_device` owns exactly one handle and this is its only close.
        let _ = unsafe { CloseHandle(self.0) };
    }
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(once(0)).collect()
}

/// How a storage device describes itself.
struct Descriptor {
    bus: i32,
    removable_media: bool,
}

fn open_device(letter: char) -> Option<DeviceHandle> {
    let path = wide(&format!(r"\\.\{letter}:"));
    // SAFETY: `path` is NUL-terminated and lives for the call; sharing read and
    // write lets the query run while Explorer has the volume open.
    let handle = unsafe {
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
    Some(DeviceHandle(handle))
}

fn query_property(handle: &DeviceHandle, out: *mut core::ffi::c_void, out_size: u32) -> Option<u32> {
    let query = STORAGE_PROPERTY_QUERY {
        PropertyId: StorageDeviceProperty,
        QueryType: PropertyStandardQuery,
        AdditionalParameters: [0],
    };
    let mut returned = 0u32;
    // SAFETY: the query struct outlives the call, and `out` points at a buffer of
    // exactly `out_size` bytes supplied by the caller of this helper.
    unsafe {
        DeviceIoControl(
            handle.0,
            IOCTL_STORAGE_QUERY_PROPERTY,
            Some(addr_of!(query).cast()),
            size_of::<STORAGE_PROPERTY_QUERY>() as u32,
            Some(out),
            out_size,
            Some(&mut returned),
            None,
        )
    }
    .ok()?;
    Some(returned)
}

/// Reads the storage descriptor, validating every length the kernel reports.
fn descriptor(handle: &DeviceHandle) -> Option<Descriptor> {
    let mut header = STORAGE_DESCRIPTOR_HEADER::default();
    // SAFETY: `header` is a local of exactly the size passed, written by the call.
    let returned = query_property(
        handle,
        addr_of_mut!(header).cast(),
        size_of::<STORAGE_DESCRIPTOR_HEADER>() as u32,
    )?;
    // A short reply means the header itself is incomplete: reading `Size` from it
    // would be reading past what the call actually wrote.
    if (returned as usize) < size_of::<STORAGE_DESCRIPTOR_HEADER>() {
        return None;
    }
    let size = header.Size as usize;
    if size < size_of::<STORAGE_DEVICE_DESCRIPTOR>() || size > MAX_DESCRIPTOR_BYTES {
        return None;
    }
    let mut buffer = vec![0u8; size];
    let filled = query_property(handle, buffer.as_mut_ptr().cast(), size as u32)? as usize;
    if filled < size_of::<STORAGE_DEVICE_DESCRIPTOR>() || filled > size {
        return None;
    }
    // SAFETY: `buffer` has at least `size_of::<STORAGE_DEVICE_DESCRIPTOR>()`
    // initialised bytes (checked above) and is read unaligned, so the Vec's byte
    // alignment is not relied on; the copy is owned by this frame.
    let value = unsafe { ptr::read_unaligned(buffer.as_ptr().cast::<STORAGE_DEVICE_DESCRIPTOR>()) };
    Some(Descriptor {
        bus: value.BusType.0,
        removable_media: value.RemovableMedia,
    })
}

/// Every mounted volume, in drive-letter order.
pub(crate) fn volumes() -> Vec<VolumeFacts> {
    // SAFETY: `GetLogicalDrives` takes no arguments and returns a bit mask.
    let mask = unsafe { GetLogicalDrives() };
    let mut facts = Vec::new();
    for index in 0..26u32 {
        if mask & (1u32 << index) == 0 {
            continue;
        }
        let letter = char::from(b'A' + index as u8);
        if let Some(volume) = read_volume(letter) {
            facts.push(volume);
        }
    }
    facts
}

/// `DRIVE_NO_ROOT_DIR`.
const DRIVE_NO_ROOT_DIR: u32 = 1;

static GENERATIONS: [AtomicU64; 26] = [const { AtomicU64::new(0) }; 26];

pub(crate) fn invalidate(mask: u32) {
    for (index, generation) in GENERATIONS.iter().enumerate() {
        if mask == 0 || mask & (1u32 << index) != 0 {
            generation.fetch_add(1, Ordering::SeqCst);
        }
    }
}

pub(crate) fn mount_key(letter: char) -> Option<String> {
    use sha2::{Digest, Sha256};
    let letter = letter.to_ascii_uppercase();
    if !letter.is_ascii_uppercase() { return None; }
    let generation = &GENERATIONS[(letter as u8 - b'A') as usize];
    let before = generation.load(Ordering::SeqCst);
    let guid = volume_name(letter)?;
    if before != generation.load(Ordering::SeqCst) { return None; }
    Some(format!("{:x}-{before}", Sha256::digest(guid.as_bytes())))
}

pub(super) fn volume_name(letter: char) -> Option<String> {
    if !letter.is_ascii_uppercase() { return None; }
    let root = wide(&format!("{letter}:\\"));
    let mut guid = [0u16; 64];
    // SAFETY: the drive root is terminated and the writable slice carries its own size.
    unsafe { GetVolumeNameForVolumeMountPointW(PCWSTR(root.as_ptr()), &mut guid) }.ok()?;
    let end = guid.iter().position(|ch| *ch == 0)?;
    if end == 0 { return None; }
    String::from_utf16(&guid[..end]).ok()
}

fn read_volume(letter: char) -> Option<VolumeFacts> {
    let root = wide(&format!("{letter}:\\"));
    // SAFETY: NUL-terminated root path, borrowed for the call only.
    let drive_type = unsafe { GetDriveTypeW(PCWSTR(root.as_ptr())) };
    if drive_type == DRIVE_NO_ROOT_DIR {
        return None;
    }

    let mount = mount_key(letter)?;
    let probe = open_device(letter).and_then(|handle| descriptor(&handle));

    let mut name = [0u16; MAX_LABEL_UNITS];
    let mut file_system = [0u16; MAX_LABEL_UNITS];
    let mut serial = 0u32;
    // SAFETY: `name`, `file_system` and `serial` are locals sized as the API
    // expects; the optional outputs are not requested.
    let named = unsafe {
        GetVolumeInformationW(
            PCWSTR(root.as_ptr()),
            Some(&mut name),
            Some(&mut serial),
            None,
            None,
            Some(&mut file_system),
        )
    }
    .is_ok();
    let wide_string = |buffer: &[u16]| {
        let len = buffer.iter().position(|unit| *unit == 0).unwrap_or(buffer.len());
        String::from_utf16_lossy(&buffer[..len])
    };
    if !named { return None; }
    let label = wide_string(&name);
    let file_system = wide_string(&file_system);

    let mut free = 0u64;
    let mut total = 0u64;
    // SAFETY: both locals are valid `u64` outputs for the call.
    if unsafe {
        GetDiskFreeSpaceExW(
            PCWSTR(root.as_ptr()),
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

    if mount_key(letter)? != mount { return None; }
    Some(VolumeFacts {
        letter,
        mount,
        label,
        serial,
        file_system,
        total_bytes: total,
        free_bytes: free,
        drive_type,
        bus: probe.as_ref().map(|value| value.bus),
        removable_media: probe.map(|value| value.removable_media).unwrap_or(false),
    })
}
