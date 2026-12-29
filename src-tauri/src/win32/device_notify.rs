//! `WM_DEVICECHANGE` payload parsing.
//!
//! `lParam` points at a `DEV_BROADCAST_*` structure whose own `dbch_size` says how
//! much of it is valid. Both that pointer and that length come from the system, so
//! every read below is guarded: no header, no read.

use std::mem::size_of;

use windows::Win32::{
    UI::WindowsAndMessaging::{
        DBT_DEVTYP_VOLUME, DBT_DEVICEARRIVAL, DBT_DEVICEREMOVECOMPLETE, DEV_BROADCAST_HDR,
        DEV_BROADCAST_VOLUME, WM_DEVICECHANGE,
    },
};

/// A volume appeared or went away.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum VolumeEvent {
    Arrived,
    Removed,
}

/// Whether `message` reports a volume arriving or leaving.
///
/// `lparam` is the raw message parameter; a null or undersized payload yields
/// `None` instead of being dereferenced.
pub(crate) fn volume_event(message: u32, wparam: usize, lparam: isize) -> Option<(VolumeEvent, u32)> {
    if message != WM_DEVICECHANGE || lparam == 0 {
        return None;
    }
    let event = match wparam as u32 {
        DBT_DEVICEARRIVAL => VolumeEvent::Arrived,
        DBT_DEVICEREMOVECOMPLETE => VolumeEvent::Removed,
        _ => return None,
    };
    let header_bytes = lparam as *const u8;
    // SAFETY: `lParam` of WM_DEVICECHANGE points at a DEV_BROADCAST_HDR whose
    // `dbch_size` field is at offset 0; the copy is unaligned so the sender's
    // alignment is irrelevant, and only the header's own declared size is read.
    let header = unsafe { read_unaligned::<DEV_BROADCAST_HDR>(header_bytes) };
    if (header.dbch_size as usize) < size_of::<DEV_BROADCAST_HDR>() {
        return None;
    }
    if header.dbch_devicetype != DBT_DEVTYP_VOLUME {
        return None;
    }
    // The device type says a DEV_BROADCAST_VOLUME follows; check that the sender
    // declared at least that many bytes before trusting anything in it.
    if (header.dbch_size as usize) < size_of::<DEV_BROADCAST_VOLUME>() {
        return None;
    }
    // SAFETY: both type and declared payload size were checked above.
    let volume = unsafe { read_unaligned::<DEV_BROADCAST_VOLUME>(header_bytes) };
    Some((event, volume.dbcv_unitmask))
}

/// Copies `T` out of `source`, which is only guaranteed to be readable, not aligned.
///
/// # Safety
///
/// `source` must point at `size_of::<T>()` readable bytes.
unsafe fn read_unaligned<T: Copy>(source: *const u8) -> T {
    // SAFETY: the caller guarantees the byte range is readable; the read is
    // unaligned by construction.
    unsafe { std::ptr::read_unaligned(source.cast::<T>()) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::UI::WindowsAndMessaging::{
        DBT_DEVICEREMOVEPENDING, DEV_BROADCAST_VOLUME_FLAGS,
    };

    #[test]
    fn null_and_foreign_payloads_are_rejected() {
        assert_eq!(volume_event(WM_DEVICECHANGE, DBT_DEVICEARRIVAL as usize, 0), None);
        // Not a device-change message at all.
        assert_eq!(volume_event(0x0010, DBT_DEVICEARRIVAL as usize, 8), None);
        // A pending removal is not an arrival or a completion.
        assert_eq!(
            volume_event(WM_DEVICECHANGE, DBT_DEVICEREMOVEPENDING as usize, 0),
            None
        );
    }

    #[test]
    fn a_declared_too_small_payload_is_rejected() {
        let tiny = DEV_BROADCAST_HDR {
            dbch_size: 4,
            dbch_devicetype: DBT_DEVTYP_VOLUME,
            dbch_reserved: 0,
        };
        assert_eq!(volume_event(WM_DEVICECHANGE, DBT_DEVICEARRIVAL as usize, address(&tiny)), None);

        let header_only = DEV_BROADCAST_HDR {
            dbch_size: size_of::<DEV_BROADCAST_HDR>() as u32,
            dbch_devicetype: DBT_DEVTYP_VOLUME,
            dbch_reserved: 0,
        };
        assert_eq!(volume_event(WM_DEVICECHANGE, DBT_DEVICEARRIVAL as usize, address(&header_only)), None);

        let volume = DEV_BROADCAST_VOLUME {
            dbcv_size: size_of::<DEV_BROADCAST_VOLUME>() as u32,
            dbcv_devicetype: DBT_DEVTYP_VOLUME.0,
            dbcv_reserved: 0,
            dbcv_unitmask: 1,
            dbcv_flags: DEV_BROADCAST_VOLUME_FLAGS(0),
        };
        assert_eq!(
            volume_event(WM_DEVICECHANGE, DBT_DEVICEARRIVAL as usize, address(&volume)),
            Some((VolumeEvent::Arrived, 1))
        );
        assert_eq!(
            volume_event(WM_DEVICECHANGE, DBT_DEVICEREMOVECOMPLETE as usize, address(&volume)),
            Some((VolumeEvent::Removed, 1))
        );
    }

    fn address<T>(value: &T) -> isize {
        value as *const T as isize
    }
}
