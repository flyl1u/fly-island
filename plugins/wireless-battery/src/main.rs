mod reader;
mod panel;
mod embedded;
mod alerts;

use fly_island_plugin_sdk::{json, run_manual_publish as run};
use std::{sync::{Arc, Mutex}, time::Duration};

#[derive(Default)]
struct State {
    devices: Vec<reader::Device>,
    reading: bool,
    read_failed: bool,
    page: usize,
    alerts: alerts::Alerts,
}

fn main() {
    let state = Arc::new(Mutex::new(State { alerts: alerts::Alerts::load(), ..State::default() }));
    let polling = Arc::clone(&state);
    let actions = Arc::clone(&state);
    let result = run(Duration::from_secs(60), move |settings| {
        let mut value = polling.lock().map_err(|_| "State unavailable")?;
        if !value.reading {
            value.reading = true;
            let worker = Arc::clone(&polling);
            let settings = settings.clone();
            std::thread::spawn(move || {
                let result = reader::read();
                if let Ok(mut state) = worker.lock() {
                    state.reading = false;
                    state.read_failed = result.is_err();
                    state.devices = result.unwrap_or_default();
                    let devices = state.devices.clone();
                    state.alerts.observe(&devices, &settings);
                    let _ = fly_island_plugin_sdk::publish(panel::snapshot(&state, &settings));
                }
            });
        }
        // Both publishers hold the same state lock through stdout publication.
        fly_island_plugin_sdk::publish(panel::snapshot(&value, settings)).map_err(|e| e.to_string())
    }, move |id, _settings| {
        let mut value = actions.lock().map_err(|_| "State unavailable")?;
        match id {
            "refresh" => {},
            "next" => value.page = value.page.wrapping_add(1),
            _ => return Err("Action unavailable".into()),
        }
        Ok(json!(true))
    });
    if result.is_err() { std::process::exit(1); }
}
