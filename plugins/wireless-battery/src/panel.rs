use crate::State;
use fly_island_plugin_sdk::{json, Value};

pub fn snapshot(state: &State, settings: &Value) -> Value {
    let en = settings["language"] == "en";
    let text = |zh, english| if en { english } else { zh };
    let pages = state.devices.len().div_ceil(15).max(1);
    let page = state.page % pages;
    let mut rows: Vec<Value> = state.devices.iter().skip(page * 15).take(15).map(|d| {
        let current = d.connected && !d.asleep;
        let valid_percent = (current && (0..=100).contains(&d.percent)).then_some(d.percent);
        let percent = valid_percent.filter(|_| d.level.is_empty());
        let status = if !d.connected { text("未连接", "Disconnected") }
            else if d.asleep { text("休眠", "Asleep") }
            else if d.charging { text("充电中", "Charging") }
            else if valid_percent.is_none() { text("电量未知", "Battery unknown") }
            else { "" };
        let coarse = if valid_percent.is_some() && !d.level.is_empty() { d.battery_label(en) } else { String::new() };
        let cached = if state.readings.stale(&d.key) { text("暂时读取失败 · 显示上次电量", "Reading temporarily failed · Showing last reading") } else { "" };
        let detail = [d.via.as_str(), d.detail.as_str(), coarse.as_str(), status, cached].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" · ");
        json!({"id":format!("battery:{}", d.key),"title":d.name,"detail":detail,"percent":percent,
            "tone":if valid_percent.is_some_and(|p| p <= crate::alerts::threshold(settings)) && !d.charging {"warning"} else {"normal"}})
    }).collect();
    let current = state.audio.devices.iter().find(|device| Some(&device.id) == state.audio.current_id.as_ref());
    let audio_detail = match state.audio.error {
        Some("rollback-failed") => text("未能恢复原输出，请在系统声音设置中检查", "Could not restore output. Check Windows sound settings"),
        Some("switch-failed") => text("切换失败，已恢复原输出，请重试", "Switch failed; original output restored. Try again"),
        Some("disconnected") => text("所选输出已断开，请重新选择", "Selected output disconnected. Choose another output"),
        Some("unbound") => text("请先在插件设置中选择不同的扬声器和耳机", "Choose distinct speakers and headphones in plugin settings first"),
        Some(_) => text("暂时无法读取音频输出，请刷新", "Audio output unavailable. Try refreshing"),
        None => current.map_or(text("未知", "Unknown"), |device| device.name.as_str()),
    };
    rows.insert(0, json!({"id":"audio-output","title":text("当前输出", "Current output"),"detail":audio_detail,
        "tone":if state.audio.error.is_some() {"warning"} else {"normal"}}));
    let note = if state.reading { text("正在读取设备", "Reading devices") }
        else if state.read_failed { text("暂时读不到设备电量，请稍后刷新", "Battery readings are unavailable. Try refreshing later") }
        else if state.devices.is_empty() { text("没有取得设备电量，接收器存在不代表设备已连接", "No battery readings; a receiver alone does not confirm a connection") }
        else { "BatteryHub" };
    let mut actions = vec!["refresh"];
    if pages > 1 { actions.push("next"); }
    for (role, action) in [("speaker", "switch-speaker"), ("headset", "switch-headset")] {
        if crate::audio::binding(settings, role).is_some_and(|id| state.audio.devices.iter().any(|device| device.id == id)) { actions.push(action); }
    }
    let title = text("设备电量", "Device batteries");
    let headline = if pages > 1 { format!("{title} {}/{}",page+1,pages) } else { title.to_owned() };
    json!({"notifications": state.alerts.notifications(settings), "panel":{"headline":headline,
        "note":note,"rows":rows,"actions":actions,"attention":false}})
}

#[cfg(test)] mod tests {
    use super::*;
    #[test] fn retry_shows_reading_before_the_previous_failure() {
        let state = State { reading: true, read_failed: true, ..State::default() };
        assert_eq!(snapshot(&state, &json!({}))["panel"]["note"], "正在读取设备");
        assert_eq!(snapshot(&state, &json!({"language":"en"}))["panel"]["note"], "Reading devices");
    }
    #[test] fn coarse_level_is_not_rendered_as_an_exact_percentage() {
        let devices = crate::reader::parse(br#"[{"key":"pad","name":"Controller","percent":25,"level":"Low"}]"#).expect("fixture");
        let view = snapshot(&State { devices, ..State::default() }, &json!({"language":"en"}));
        assert!(view["panel"]["rows"][1]["percent"].is_null());
        assert!(view["panel"]["rows"][1]["detail"].as_str().expect("detail").contains("Low (≈25%)"));
    }
    #[test] fn runtime_has_no_upstream_update_action_or_network_permission() {
        assert_eq!(snapshot(&State::default(), &json!({}))["panel"]["actions"], json!(["refresh"]));
        let manifest: Value = serde_json::from_str(include_str!("../fly-island-plugin.json")).expect("manifest");
        assert!(!manifest["permissions"].as_array().expect("permissions").contains(&json!("network")));
        assert!(manifest["actions"].as_array().expect("actions").iter().all(|action| action["id"] != "update"));
    }
    #[test] fn stale_values_are_not_shown_as_current() {
        let state = State { devices: crate::reader::parse(br#"[{"key":"a","name":"M","percent":82,"asleep":true}]"#).expect("fixture"), ..State::default() };
        assert!(snapshot(&state, &json!({}))["panel"]["rows"][1]["percent"].is_null());
        assert_eq!(snapshot(&state, &json!({}))["panel"]["headline"], "设备电量");
    }
    #[test] fn paginates_without_losing_devices() {
        let state = State { devices: (0..17).map(|i| crate::reader::Device {key:i.to_string(),name:"Mouse".into(),via:String::new(),percent:80,level:String::new(),detail:String::new(),charging:false,asleep:false,connected:true}).collect(), page: 1, ..State::default() };
        assert_eq!(snapshot(&state, &json!({}))["panel"]["rows"].as_array().expect("rows").len(),3);
    }
    #[test] fn audio_bindings_respect_v1_bounds_and_disconnected_devices() {
        let mut state = State { devices: (0..16).map(|i| crate::reader::Device {key:i.to_string(),name:"Mouse".into(),via:String::new(),percent:80,level:String::new(),detail:String::new(),charging:false,asleep:false,connected:true}).collect(), ..State::default() };
        state.audio.devices = vec![crate::audio::Output { id: "spk".into(), name: "Speakers".into() }, crate::audio::Output { id: "hp".into(), name: "Headphones".into() }];
        state.audio.current_id = Some("spk".into());
        let settings = json!({"speaker-output":"spk","headset-output":"hp"});
        let view = snapshot(&state, &settings);
        assert_eq!(view["panel"]["rows"].as_array().expect("rows").len(), 16);
        assert_eq!(view["panel"]["actions"], json!(["refresh", "next", "switch-speaker", "switch-headset"]));
        assert_eq!(view["panel"]["rows"][0]["detail"], "Speakers");
        state.audio.devices.pop();
        assert_eq!(snapshot(&state, &settings)["panel"]["actions"], json!(["refresh", "next", "switch-speaker"]));
    }
}
