//! Windows Core Audio adapter. COM ownership and ABI details stay in this module.
use std::{ffi::c_void, marker::PhantomData};
use windows::{core::{Interface, IUnknown_Vtbl, GUID, HRESULT, PCWSTR, PWSTR}, Win32::{
    Devices::FunctionDiscovery::PKEY_Device_FriendlyName,
    Media::Audio::{eRender, ERole, IMMDeviceEnumerator, MMDeviceEnumerator, DEVICE_STATE_ACTIVE},
    System::Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, CoTaskMemFree, CLSCTX_ALL, COINIT_MULTITHREADED, STGM_READ,
        StructuredStorage::{PropVariantClear, PropVariantToStringAlloc}},
}};
use crate::audio::{Backend, Output};

windows::core::define_interface!(PolicyConfig, PolicyConfigVtable, 0xf8679f50_850a_41cf_9c72_430f290290c8);
#[repr(C)]
pub struct PolicyConfigVtable {
    base: IUnknown_Vtbl,
    // IPolicyConfig's ten format/period/share/property methods precede SetDefaultEndpoint.
    reserved: [usize; 10],
    set_default_endpoint: unsafe extern "system" fn(*mut c_void, PCWSTR, ERole) -> HRESULT,
}

const POLICY_CONFIG: GUID = GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);

struct Apartment(PhantomData<*const ()>);
impl Drop for Apartment {
    fn drop(&mut self) {
        // SAFETY: balances this thread's successful CoInitializeEx; the guard is not Send.
        unsafe { CoUninitialize(); }
    }
}
struct Text(PWSTR);
impl Text {
    fn string(&self) -> Result<String, ()> {
        if self.0.is_null() { return Err(()); }
        // SAFETY: only live, COM-allocated, NUL-terminated strings construct Text.
        unsafe { self.0.to_string() }.map_err(|_| ())
    }
}
impl Drop for Text {
    fn drop(&mut self) {
        // SAFETY: GetId/PropVariantToStringAlloc use the COM task allocator, freed once here.
        unsafe { CoTaskMemFree(Some(self.0.as_ptr().cast())); }
    }
}

pub struct System {
    devices: IMMDeviceEnumerator,
    // Interfaces must be dropped before uninitializing COM.
    _apartment: Apartment,
}
impl System {
    pub fn open() -> Result<Self, ()> {
        // SAFETY: no reserved pointer; success (including S_FALSE) gets a matching guard.
        unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.ok().map_err(|_| ())?;
        let apartment = Apartment(PhantomData);
        // SAFETY: known COM class, no aggregation, owned reference-counted interface.
        let devices = unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL) }.map_err(|_| ())?;
        Ok(Self { devices, _apartment: apartment })
    }
}
impl Backend for System {
    fn outputs(&self) -> Result<Vec<Output>, ()> {
        // SAFETY: live enumerator; only active render endpoints, never capture devices.
        let collection = unsafe { self.devices.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE) }.map_err(|_| ())?;
        // SAFETY: collection is a live COM interface.
        let count = unsafe { collection.GetCount() }.map_err(|_| ())?;
        if count > 128 { return Err(()); }
        let mut outputs = Vec::new();
        for index in 0..count {
            // SAFETY: index is within the count returned by this collection.
            let device = unsafe { collection.Item(index) }.map_err(|_| ())?;
            // SAFETY: live device; GetId transfers a task-allocated string.
            let id = Text(unsafe { device.GetId() }.map_err(|_| ())?).string()?;
            // SAFETY: read-only property store on the live device.
            let store = unsafe { device.OpenPropertyStore(STGM_READ) }.map_err(|_| ())?;
            // SAFETY: known property key; value owns its property allocation.
            let mut value = unsafe { store.GetValue(&PKEY_Device_FriendlyName) }.map_err(|_| ())?;
            // SAFETY: value stays alive until conversion returns; the result has independent ownership.
            let name = unsafe { PropVariantToStringAlloc(&value) }.map(Text).map_err(|_| ()).and_then(|text| text.string());
            // SAFETY: clear the initialized property exactly once, including conversion errors.
            let _ = unsafe { PropVariantClear(&mut value) };
            let name = name.map_err(|_| ())?;
            if !id.is_empty() && id.len() <= 4096 && !id.contains('\0') && !name.is_empty() && name.len() <= 512 && !name.contains('\0') {
                outputs.push(Output { id, name });
            }
        }
        if serde_json::to_vec(&outputs).map_err(|_| ())?.len() > 64 * 1024 { return Err(()); }
        Ok(outputs)
    }
    fn default(&self, role: usize) -> Result<String, ()> {
        if role > 2 { return Err(()); }
        // SAFETY: live enumerator; validated role and render flow only.
        let device = unsafe { self.devices.GetDefaultAudioEndpoint(eRender, ERole(role as i32)) }.map_err(|_| ())?;
        // SAFETY: live device; the returned string is task-allocated.
        Text(unsafe { device.GetId() }.map_err(|_| ())?).string()
    }
    fn set_default(&self, id: &str, role: usize) -> Result<(), ()> {
        if role > 2 || id.is_empty() || id.len() > 4096 || id.contains('\0') { return Err(()); }
        // Re-enumerate immediately before changing output, including on rollback.
        if !self.outputs()?.iter().any(|output| output.id == id) { return Err(()); }
        // SAFETY: documented Windows PolicyConfig class/interface pair; owned COM reference.
        let policy: PolicyConfig = unsafe { CoCreateInstance(&POLICY_CONFIG, None, CLSCTX_ALL) }.map_err(|_| ())?;
        let wide: Vec<u16> = id.encode_utf16().chain(Some(0)).collect();
        // SAFETY: PolicyConfig IID fixes this vtable layout; wide lives through the call and role is validated.
        unsafe { (policy.vtable().set_default_endpoint)(policy.as_raw(), PCWSTR(wide.as_ptr()), ERole(role as i32)) }.ok().map_err(|_| ())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn capture(system: &System) -> [Option<String>; 3] {
        std::array::from_fn(|role| {
            // SAFETY: live enumerator, read-only capture endpoint and a role in 0..3.
            let device = unsafe { system.devices.GetDefaultAudioEndpoint(windows::Win32::Media::Audio::eCapture, ERole(role as i32)) }.ok()?;
            // SAFETY: live device returns a task-allocated, NUL-terminated ID.
            Text(unsafe { device.GetId() }.ok()?).string().ok()
        })
    }
    struct Restore<'a> { system: &'a System, original: [String; 3] }
    impl Drop for Restore<'_> {
        fn drop(&mut self) {
            for (role, id) in self.original.iter().enumerate() {
                if self.system.default(role).ok().as_deref() != Some(id) { let _ = self.system.set_default(id, role); }
            }
        }
    }
    #[test]
    #[ignore = "Briefly switches real Windows outputs and restores all original roles; run explicitly on a test machine"]
    fn real_audio_switch_and_restore() {
        let system = System::open().expect("Windows audio COM");
        let outputs = system.outputs().expect("active render endpoints");
        let before = std::array::from_fn(|role| system.default(role).expect("default render endpoint"));
        let before_capture = capture(&system);
        let restore = Restore { system: &system, original: before };
        // Verify PolicyConfig's ABI with a no-change write before trying an alternate output.
        system.set_default(&restore.original[1], 1).expect("PolicyConfig read-back probe");
        let alternate = outputs.iter().find(|output| output.id != restore.original[1]);
        let target = alternate.map_or(restore.original[1].as_str(), |output| output.id.as_str());
        let result = crate::audio::execute(&system, Some(target));
        assert_eq!(result.error, None, "switch must be confirmed");
        assert_eq!(system.default(0).expect("console"), target);
        assert_eq!(system.default(1).expect("media"), target);
        assert_eq!(system.default(2).expect("communications"), restore.original[2]);
        assert_eq!(capture(&system), before_capture, "capture defaults must never change");
        for (role, id) in restore.original.iter().enumerate() { system.set_default(id, role).expect("restore original output"); }
        for (role, id) in restore.original.iter().enumerate() { assert_eq!(&system.default(role).expect("restored role"), id); }
        assert_eq!(capture(&system), before_capture);
        println!("Audio smoke: {} active outputs; alternate switch: {}; console/media restored; communications/capture unchanged", outputs.len(), alternate.is_some());
    }
}
