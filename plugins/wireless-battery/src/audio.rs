use serde::Serialize;

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub devices: Vec<Output>,
    pub current_id: Option<String>,
    pub error: Option<&'static str>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Output { pub id: String, pub name: String }

pub trait Backend {
    fn outputs(&self) -> Result<Vec<Output>, ()>;
    fn default(&self, role: usize) -> Result<String, ()>;
    fn set_default(&self, id: &str, role: usize) -> Result<(), ()>;
}

pub fn binding<'a>(settings: &'a serde_json::Value, role: &str) -> Option<&'a str> {
    let key = match role { "speaker" => "speaker-output", "headset" => "headset-output", _ => return None };
    let id = settings[key].as_str().filter(|id| !id.is_empty() && id.len() <= 4096 && !id.contains('\0'))?;
    (settings["speaker-output"] != settings["headset-output"]).then_some(id)
}

pub fn execute(backend: &impl Backend, target: Option<&str>) -> Snapshot {
    let Ok(devices) = backend.outputs() else { return Snapshot { error: Some("unavailable"), ..Snapshot::default() }; };
    let mut snapshot = Snapshot { devices, current_id: backend.default(1).ok(), error: None };
    if snapshot.current_id.is_none() { snapshot.error = Some("unavailable"); }
    let Some(target) = target else { return snapshot };
    if target.is_empty() || target.len() > 4096 || target.contains('\0') {
        snapshot.error = Some("unbound");
        return snapshot;
    }
    if !snapshot.devices.iter().any(|device| device.id == target) {
        snapshot.error = Some("disconnected");
        return snapshot;
    }
    let old = [backend.default(0), backend.default(1), backend.default(2)];
    let [Ok(console), Ok(media), Ok(communications)] = old else {
        snapshot.error = Some("unavailable");
        return snapshot;
    };
    let old = [console, media, communications];
    // Match Device Battery: change console/media only, and verify communications was preserved.
    let switched = (0..2).all(|role| backend.default(role).is_ok_and(|id| id == target) || backend.set_default(target, role).is_ok());
    let expected = [target, target, old[2].as_str()];
    if !switched || (0..3).any(|role| backend.default(role).ok().as_deref() != Some(expected[role])) {
        // A driver can reject one role after accepting another. Restore and read back every role.
        for (role, id) in old.iter().enumerate() {
            if backend.default(role).ok().as_deref() != Some(id) { let _ = backend.set_default(id, role); }
        }
        snapshot.error = Some(if (0..3).all(|role| backend.default(role).ok().as_deref() == Some(old[role].as_str())) {
            "switch-failed"
        } else { "rollback-failed" });
    }
    snapshot.current_id = backend.default(1).ok();
    if snapshot.error.is_none() && snapshot.current_id.as_deref() != Some(target) { snapshot.error = Some("unavailable"); }
    snapshot
}

pub fn system(target: Option<&str>) -> Snapshot {
    #[cfg(windows)] {
        match crate::win32::audio::System::open() {
            Ok(system) => execute(&system, target),
            Err(_) => Snapshot { error: Some("unavailable"), ..Snapshot::default() },
        }
    }
    #[cfg(not(windows))] {
        let _ = target;
        Snapshot { error: Some("unavailable"), ..Snapshot::default() }
    }
}

#[cfg(test)] mod tests;
