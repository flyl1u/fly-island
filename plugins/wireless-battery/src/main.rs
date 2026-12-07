mod reader;
mod panel;
mod embedded;
mod alerts;
mod audio;
mod readings;
#[cfg(windows)] mod win32;

use fly_island_plugin_sdk::{json, run_manual_publish as run};
use std::{sync::{Arc, Mutex, atomic::{AtomicBool, Ordering}}, thread::JoinHandle, time::{Duration, Instant}};

#[derive(Default)]
struct State {
    devices: Vec<reader::Device>,
    readings: readings::Readings,
    reading: bool,
    read_failed: bool,
    page: usize,
    alerts: alerts::Alerts,
    worker: Option<JoinHandle<()>>,
    next_read: Option<Instant>,
    refresh_requested: bool,
    published: Option<fly_island_plugin_sdk::Value>,
    audio: audio::Snapshot,
    next_audio_read: Option<Instant>,
}

impl State {
    fn finish_read(&mut self, result: Result<Vec<reader::Device>, String>, settings: &fly_island_plugin_sdk::Value, instant: Instant) {
        self.reading = false;
        self.read_failed = result.is_err();
        let fresh = result.unwrap_or_default();
        self.alerts.observe(&fresh, settings);
        self.readings.update(&mut self.devices, fresh, instant);
    }
    fn should_read(&self) -> bool {
        !self.reading && (self.refresh_requested || self.next_read.is_none_or(|next| Instant::now() >= next))
    }
    fn expire_readings(&mut self, settings: &fly_island_plugin_sdk::Value, instant: Instant) {
        // All readings from the latest scan share a timestamp. Older, display-only
        // rows can expire without invalidating a pending alert from that scan.
        if self.readings.expire(&mut self.devices, instant) { self.alerts.observe(&[], settings); }
    }
    fn publish(&mut self, settings: &fly_island_plugin_sdk::Value) -> Result<(), String> {
        let snapshot = panel::snapshot(self, settings);
        if self.published.as_ref() != Some(&snapshot) {
            fly_island_plugin_sdk::publish(snapshot.clone()).map_err(|e| e.to_string())?;
            self.published = Some(snapshot);
        }
        Ok(())
    }
}

fn main() {
    let state = Arc::new(Mutex::new(State { alerts: alerts::Alerts::load(), ..State::default() }));
    let polling = Arc::clone(&state);
    let actions = Arc::clone(&state);
    let cancelled = Arc::new(AtomicBool::new(false));
    let stop = Arc::clone(&cancelled);
    let result = run(Duration::from_secs(1), move |settings| {
        let mut value = polling.lock().map_err(|_| "State unavailable")?;
        value.expire_readings(settings, Instant::now());
        if value.next_audio_read.is_none_or(|next| Instant::now() >= next) {
            value.audio = audio::system(None);
            value.next_audio_read = Some(Instant::now() + Duration::from_secs(5));
        }
        if value.should_read() {
            value.reading = true;
            value.read_failed = false;
            value.refresh_requested = false;
            value.next_read = Some(Instant::now() + Duration::from_secs(60));
            let worker = Arc::clone(&polling);
            let settings = settings.clone();
            let stop = Arc::clone(&stop);
            value.worker = Some(std::thread::spawn(move || {
                let result = reader::read(&stop);
                if stop.load(Ordering::Acquire) { return; }
                if let Ok(mut state) = worker.lock() {
                    state.finish_read(result, &settings, Instant::now());
                    let _ = state.publish(&settings);
                }
            }));
        }
        // Both publishers hold the same state lock through stdout publication.
        value.publish(settings)
    }, move |id, settings| {
        let mut value = actions.lock().map_err(|_| "State unavailable")?;
        match id {
            receipt if receipt.starts_with("ack-low-battery:") => {
                let accepted = value.alerts.acknowledge(receipt)?;
                value.publish(settings)?;
                return Ok(json!(accepted));
            }
            "refresh" => { if !value.reading { value.refresh_requested = true; } value.next_audio_read = None; },
            "next" => value.page = value.page.wrapping_add(1),
            "audio-outputs" | "switch-speaker" | "switch-headset" => {
                let target = id.strip_prefix("switch-").map(|role| audio::binding(settings, role).unwrap_or(""));
                value.audio = audio::system(target);
                value.next_audio_read = Some(Instant::now() + Duration::from_secs(5));
                value.publish(settings)?;
                return serde_json::to_value(&value.audio).map_err(|error| error.to_string());
            }
            _ => return Err("Action unavailable".into()),
        }
        value.publish(settings)?;
        Ok(json!(true))
    });
    // SDK returns on shutdown, EOF and protocol errors. Cancel and reap our child before exit.
    cancelled.store(true, Ordering::Release);
    let worker = state.lock().ok().and_then(|mut value| value.worker.take());
    if let Some(worker) = worker { let _ = worker.join(); }
    if result.is_err() { std::process::exit(1); }
}

#[cfg(test)] mod tests {
    use super::*;
    #[test] fn paging_does_not_start_a_hardware_scan() {
        let mut state = State { next_read: Some(Instant::now() + Duration::from_secs(60)), ..State::default() };
        state.page += 1;
        assert!(!state.should_read());
        state.refresh_requested = true;
        assert!(state.should_read());
        state.reading = true;
        assert!(!state.should_read());
    }
}
