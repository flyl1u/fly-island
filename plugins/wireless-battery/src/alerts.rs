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
    event: Option<Value>,
    last_event_at: Option<Instant>,
}
impl Alerts {
    pub fn load() -> Self {
        let notified = crate::reader::data_dir().ok()
            .and_then(|p| fly_island_plugin_sdk::read_json(&p.join("alerts.json"), 512 * 1024).ok())
            .and_then(|v| serde_json::from_value::<BTreeSet<String>>(v).ok()).unwrap_or_default()
            .into_iter().filter(|key| key.len() == 64 && key.bytes().all(|b| b.is_ascii_hexdigit())).take(4096).collect();
        Self { notified, ..Self::default() }
    }

    pub fn observe(&mut self, devices: &[Device], settings: &Value) {
        if self.evaluate(devices, settings) {
            if let Ok(root) = crate::reader::data_dir() {
                let _ = std::fs::create_dir_all(&root);
                if let Ok(bytes) = serde_json::to_vec(&self.notified) {
                    let pending = root.join("alerts.pending");
                    if std::fs::write(&pending, bytes).is_ok() {
                        // One plugin process writes this state; no names or hardware paths are stored.
                        let _ = std::fs::rename(pending, root.join("alerts.json"));
                    }
                }
            }
        }
    }

    fn evaluate(&mut self, devices: &[Device], settings: &Value) -> bool {
        self.evaluate_at(devices, settings, Instant::now())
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
            } else if may_notify && d.percent <= limit && enabled(settings) && !self.notified.contains(&key) && self.notified.len() < 4096 && low.len() < 8 {
                self.notified.insert(key);
                low.push(d);
            }
        }
        if !low.is_empty() {
            self.last_event_at = Some(instant);
            let en = settings["language"] == "en";
            let body = low.iter().map(|d| format!("{}: {}",d.name.chars().take(80).collect::<String>(), d.battery_label(en))).collect::<Vec<_>>().join(" · ");
            let timestamp = now();
            self.event = Some(json!({"id":format!("low-battery-{timestamp}-{}", identity(&low[0].key)),"sourceId":"battery","appName":"Wireless Battery","icon":"plugin",
                "title":if en {"Low battery"} else {"设备电量低"},"body":body,"receivedAt":timestamp,"action":null}));
        }
        before != self.notified
    }

    pub fn notifications(&self, settings: &Value) -> Vec<Value> {
        self.event.iter().filter(|event| enabled(settings) && now().saturating_sub(event["receivedAt"].as_i64().unwrap_or(0)) <= 300_000).cloned().collect()
    }
}

#[cfg(test)] mod tests {
    use super::*;
    #[test] fn overflow_devices_are_not_latched_before_their_notification() {
        let devices: Vec<_> = (1..=17).map(|i| Device {key:format!("d{i}"),name:format!("Device{i}"),..device(10)}).collect();
        let mut alerts = Alerts::default();
        let mut ids = BTreeSet::new();
        let start = Instant::now();
        for (i, count) in [8, 16, 17].into_iter().enumerate() {
            assert!(alerts.evaluate_at(&devices, &json!({"language":"en"}), start + Duration::from_secs(i as u64 * 60)));
            assert_eq!(alerts.notified.len(), count);
            assert!(ids.insert(alerts.event.as_ref().expect("event")["id"].as_str().expect("id").to_owned()));
        }
        assert!(alerts.event.as_ref().expect("event")["body"].as_str().expect("body").contains("Device17"));
        assert!(!alerts.evaluate(&devices, &json!({})));
    }
    #[test] fn coarse_alerts_remain_approximate_and_fit_the_host_limit() {
        let mut alerts = Alerts::default();
        alerts.evaluate(&[Device {level:"Low".into(),..device(25)}], &json!({"language":"en","alert-percent":"30"}));
        assert!(alerts.event.as_ref().expect("event")["body"].as_str().expect("body").contains("Low (≈25%)"));
        let devices: Vec<_> = (0..8).map(|i| Device {key:format!("long-{i}"),name:"长".repeat(80),level:"长".repeat(1024),..device(10)}).collect();
        alerts.evaluate_at(&devices, &json!({}), Instant::now() + Duration::from_secs(10));
        assert!(alerts.event.as_ref().expect("event")["body"].as_str().expect("body").len() <= 4096);
    }
    fn device(percent: i32) -> Device { Device {key:"mouse".into(),name:"Mouse".into(),via:String::new(),percent,level:String::new(),detail:String::new(),charging:false,asleep:false,connected:true} }
    #[test] fn threshold_dedup_and_recharge() {
        let mut a = Alerts::default(); let settings = json!({"alert-percent":"30"});
        assert!(!a.evaluate(&[device(31)], &settings));
        assert!(a.evaluate(&[device(30)], &settings));
        let first = a.event.clone();
        assert!(!a.evaluate(&[device(29)], &settings)); assert_eq!(first, a.event);
        assert!(!a.evaluate(&[device(31)], &settings));
        assert!(!a.evaluate(&[device(30)], &settings));
        let mut charging = device(29); charging.charging=true;
        assert!(a.evaluate(&[charging], &settings));
        assert!(a.evaluate_at(&[device(29)], &settings, Instant::now() + Duration::from_secs(10)));
    }
    #[test] fn unknown_offline_and_disabled_do_not_alert() {
        let mut a = Alerts::default(); let mut d = device(5); d.connected=false;
        a.evaluate(&[d,device(-1)], &json!({}));
        a.evaluate(&[device(1)], &json!({"low-battery-alert":false}));
        assert!(a.event.is_none());
    }
    #[test] fn persisted_latch_does_not_replay_after_restart() {
        let a = Alerts { notified: BTreeSet::from([identity("mouse")]), ..Alerts::default() };
        let bytes = serde_json::to_vec(&a.notified).expect("serialize");
        let mut restored = Alerts {notified:serde_json::from_slice(&bytes).expect("restore"), ..Alerts::default()};
        assert!(!restored.evaluate(&[device(5)], &json!({})));
        assert!(restored.event.is_none());
    }
    #[test] fn rapid_refresh_defers_new_alerts_without_latching_them() {
        let mut alerts = Alerts::default();
        let start = Instant::now();
        let devices = [device(5), Device {key:"other".into(), ..device(5)}];
        assert!(alerts.evaluate_at(&devices[..1], &json!({}), start));
        let first = alerts.event.clone();
        assert!(!alerts.evaluate_at(&devices, &json!({}), start + Duration::from_secs(9)));
        assert_eq!(alerts.event, first);
        assert!(!alerts.notified.contains(&identity("other")));
        assert!(alerts.evaluate_at(&devices, &json!({}), start + Duration::from_secs(10)));
        assert!(alerts.notified.contains(&identity("other")));
    }
}
