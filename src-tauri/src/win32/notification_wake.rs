//! Read the shell's notification change stamps without asking WPN to enumerate its database.

use std::{ffi::c_void, ptr, sync::OnceLock};
use windows::{
    core::{w, PCSTR},
    Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress},
};

type QueryState = unsafe extern "system" fn(
    *const u64, *const c_void, *const c_void, *mut u32, *mut c_void, *mut u32,
) -> i32;

// Windows Notification Facility states: toast publication, Windows 11 history total, and
// Windows 10 badge changes. Reading the change counter also detects same-count replacements.
const SHELL_STATES: [u64; 3] = [0x0D83_063E_A3BD_0035, 0x0D83_063E_A3B8_D035, 0x0D83_063E_A3BC_1035];
pub(super) type ToastStamps = [Option<u32>; SHELL_STATES.len()];

pub(super) fn toast_stamps() -> ToastStamps {
    static QUERY: OnceLock<Option<QueryState>> = OnceLock::new();
    let Some(query) = *QUERY.get_or_init(|| {
        // SAFETY: The module is loaded for the life of the process. This export has QueryState's ABI.
        unsafe {
            let module = GetModuleHandleW(w!("ntdll.dll")).ok()?;
            let address = GetProcAddress(module, PCSTR(c"NtQueryWnfStateData".as_ptr().cast()))?;
            Some(std::mem::transmute::<unsafe extern "system" fn() -> isize, QueryState>(address))
        }
    }) else {
        return [None; SHELL_STATES.len()];
    };
    SHELL_STATES.map(|name| {
        let mut stamp = 0;
        let mut payload = [0u8; 256];
        let mut size = payload.len() as u32;
        // SAFETY: Pass the state identifier and writable storage matching the declared size.
        // Null type and scope select the state's default type and current session.
        let status = unsafe {
            query(&name, ptr::null(), ptr::null(), &mut stamp, payload.as_mut_ptr().cast(), &mut size)
        };
        (status >= 0).then_some(stamp)
    })
}
