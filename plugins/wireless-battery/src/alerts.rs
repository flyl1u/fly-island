use crate::reader::Device;
use fly_island_plugin_sdk::{json, now, Value};
use std::collections::BTreeSet;
use std::time::{Duration, Instant};

pub fn threshold(settings: &Value) -> i32 {
    settings["alert-percent"].as_str().and_then(|s| s.parse::<i32>().ok()).unwrap_or(20).clamp(1, 99)
}
fn enabled(settings: &Value) -> bool { settings["low-battery-alert"].as_bool().unwrap_or(true) }
fn identity(key: &str) -> String {
    fly_island_plugin_sdk::sha256(key.as_bytes()).iter().map(|b| format!("{b:02x}")).collect()
}

#[derive(Default)]
pub struct Alerts {
    notified: BTreeSet<String>,
    pending: BTreeSet<String>,
    event: Option<Value>,
    last_event_at: Option<Instant>,
    sequence: u64,
    dirty: bool,
}
impl Alerts {
    pub fn load() -> Self {
        let notified = crate::reader::data_dir().ok()
            .and_then(|p| fly_island_plugin_sdk::read_json(&p.join("alerts.json"), 512 * 1024).ok())
            .and_then(|v| serde_json::from_value::<BTreeSet<String>>(v).ok()).unwrap_or_default()
            .into_iter().filter(|key| key.len() == 64 && key.bytes().all(|b| b.is_ascii_hexdigit())).take(4096).collect();
        Self { notified, ..Self::default() }
    }

    fn persist(notified: &BTreeSet<String>) -> Result<(), String> {
        let root = crate::reader::data_dir()?;
        std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
        let bytes = serde_json::to_vec(notified).map_err(|e| e.to_string())?;
        let pending = root.join("alerts.pending");
        std::fs::write(&pending, bytes).map_err(|e| e.to_string())?;
        std::fs::rename(pending, root.join("alerts.json")).map_err(|e| e.to_string())
    }

    pub fn observe(&mut self, devices: &[Device], settings: &Value) {
        self.dirty |= self.evaluate_at(devices, settings, Instant::now());
        if self.dirty && Self::persist(&self.notified).is_ok() { self.dirty = false; }
    }

    fn evaluate_at(&mut self, devices: &[Device], settings: &Value, instant: Instant) -> bool {
        let before = self.notified.clone();
        let limit = threshold(settings);
        let mut low = Vec::new();
        let may_notify = self.last_event_at.is_none_or(|last| instant.saturating_duration_since(last) >= Duration::from_secs(10));
        for d in devices.iter().filter(|d| d.connected && !d.asleep && (0..=100).contains(&d.percent)) {
            let key = identity(&d.key);
            if d.charging || d.percent >= (limit + 5).min(100) {
                self.notified.remove(&key);
            } else if may_notify && d.percent <= limit && enabled(settings) && !self.notified.contains(&key) && self.notified.len() + low.len() < 4096 && low.len() < 8 {
                low.push(d);
            }
        }
        let keys: BTreeSet<_> = low.iter().map(|d| identity(&d.key)).collect();
        if !keys.is_empty() {
            let en = settings["language"] == "en";
            let body = low.iter().map(|d| format!("{}: {}", d.name.chars().take(80).collect::<String>(), d.battery_label(en))).collect::<Vec<_>>().join(" · ");
            if keys != self.pending {
                self.sequence = self.sequence.wrapping_add(1);
                let timestamp = now();
                let token = identity(&format!("{timestamp}-{}-{}", std::process::id(), self.sequence));
                let id = format!("low-battery-{token}");
                self.event = Some(json!({"id":id,"sourceId":"battery","appName":"Wireless Battery","icon":"plugin",
                    "title":if en {"Low battery"} else {"设备电量低"},"body":body,"receivedAt":timestamp,"action":format!("ack-low-battery:{id}")}));
            } else if let Some(event) = &mut self.event { event["body"] = json!(body); }
        } else if !self.pending.is_empty() {
            // Failed/offline/charging readings withdraw an unshown event. A late receipt cannot
            // confirm a replacement batch or a later discharge cycle.
            self.event = None;
        }
        self.pending = keys;
        if settings["_host-wireless-battery-receipts"] != true && !self.pending.is_empty() {
            // Older hosts have no display callbacks; keep their existing one-shot notification path.
            self.notified.extend(self.pending.iter().cloned());
            self.pending.clear();
            self.last_event_at = Some(instant);
            if let Some(event) = &mut self.event { event["action"] = Value::Null; }
        }
        before != self.notified
    }

    fn confirmed(&self, action: &str) -> Option<BTreeSet<String>> {
        let event = self.event.as_ref()?;
        if self.pending.is_empty() || event["action"].as_str() != Some(action) { return None; }
        let mut next = self.notified.clone();
        next.extend(self.pending.iter().cloned());
        Some(next)
    }

    pub fn acknowledge(&mut self, action: &str) -> Result<bool, String> {
        self.acknowledge_with(action, Self::persist)
    }

    fn acknowledge_with(&mut self, action: &str, persist: impl FnOnce(&BTreeSet<String>) -> Result<(), String>) -> Result<bool, String> {
        let Some(next) = self.confirmed(action) else { return Ok(false); };
        // Commit to disk before acknowledging. On I/O failure the host can retry this exact event.
        persist(&next)?;
        self.commit_receipt(next, Instant::now());
        Ok(true)
    }

    fn commit_receipt(&mut self, next: BTreeSet<String>, instant: Instant) {
        self.notified = next;
        self.dirty = false;
        self.pending.clear();
        self.last_event_at = Some(instant);
        if let Some(event) = &mut self.event {
            event["receivedAt"] = json!(now());
            event["action"] = json!(format!("shown-low-battery:{}", event["id"].as_str().unwrap_or_default()));
        }
    }

    pub fn notifications(&self, settings: &Value) -> Vec<Value> {
        self.event.iter().filter(|event| enabled(settings) && (!self.pending.is_empty()
            || now().saturating_sub(event["receivedAt"].as_i64().unwrap_or(0)) <= 300_000)).cloned().collect()
    }
}

#[cfg(test)] mod tests;
