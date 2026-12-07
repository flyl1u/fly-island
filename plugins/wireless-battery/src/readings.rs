use crate::reader::Device;
use std::{collections::{BTreeMap, BTreeSet}, time::{Duration, Instant}};

#[derive(Default)]
pub struct Readings {
    seen: BTreeMap<String, Instant>,
    stale: BTreeSet<String>,
}

impl Readings {
    pub fn update(&mut self, displayed: &mut Vec<Device>, fresh: Vec<Device>, instant: Instant) {
        let keys: BTreeSet<_> = fresh.iter().map(|device| device.key.clone()).collect();
        for key in &keys { self.seen.insert(key.clone(), instant); }
        self.stale = displayed.iter().filter(|device| !keys.contains(&device.key)).map(|device| device.key.clone()).collect();
        let previous = std::mem::replace(displayed, fresh);
        // Fresh devices take priority so churn cannot grow the panel beyond the reader's bound.
        displayed.extend(previous.into_iter().filter(|device| self.stale.contains(&device.key)).take(256 - displayed.len()));
        self.expire(displayed, instant);
    }

    pub fn expire(&mut self, displayed: &mut Vec<Device>, instant: Instant) -> bool {
        let mut scan_expired = false;
        displayed.retain(|device| {
            let recent = self.seen.get(&device.key).is_some_and(|last|
                instant.saturating_duration_since(*last) < Duration::from_secs(120));
            scan_expired |= !recent && !self.stale.contains(&device.key);
            recent
        });
        let keys: BTreeSet<_> = displayed.iter().map(|device| device.key.clone()).collect();
        self.seen.retain(|key, _| keys.contains(key));
        self.stale.retain(|key| keys.contains(key));
        scan_expired
    }

    pub fn stale(&self, key: &str) -> bool { self.stale.contains(key) }
}

#[cfg(test)] mod tests;
