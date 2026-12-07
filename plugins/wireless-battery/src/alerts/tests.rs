use super::*;

fn receipt_settings() -> Value { json!({"_host-wireless-battery-receipts":true}) }

#[test] fn failed_scan_keeps_cached_bars_without_rearming_or_confirming_alerts() {
    let start = Instant::now();
    let mut state = crate::State::default();
    state.alerts.notified.insert(identity("mouse"));
    state.readings.update(&mut state.devices, vec![Device { charging: true, ..device(30) }], start);
    state.finish_read(Err("temporary failure".into()), &receipt_settings(), start + Duration::from_secs(60));
    assert!(state.read_failed);
    assert_eq!(state.devices[0].percent, 30);
    assert!(state.alerts.notified.contains(&identity("mouse")));
    assert!(state.alerts.notifications(&receipt_settings()).is_empty());
    let view = crate::panel::snapshot(&state, &json!({}));
    assert_eq!(view["panel"]["rows"][1]["percent"], 30);
    assert!(view["panel"]["rows"][1]["detail"].as_str().unwrap().ends_with("暂时读取失败 · 显示上次电量"));
    let view = crate::panel::snapshot(&state, &json!({"language":"en"}));
    assert!(view["panel"]["rows"][1]["detail"].as_str().unwrap().ends_with("Reading temporarily failed · Showing last reading"));
}

#[test] fn missing_low_device_keeps_its_cached_reading_but_withdraws_unshown_alert() {
    let start = Instant::now();
    let mut state = crate::State::default();
    state.alerts.evaluate_at(&[device(10)], &receipt_settings(), start);
    let token = receipt(&state.alerts);
    state.readings.update(&mut state.devices, vec![device(10)], start);
    state.finish_read(Ok(vec![]), &receipt_settings(), start + Duration::from_secs(60));
    assert_eq!(state.devices[0].percent, 10);
    assert!(state.alerts.notifications(&receipt_settings()).is_empty());
    assert!(state.alerts.confirmed(&token).is_none());
    assert!(state.alerts.notified.is_empty());
}

#[test] fn expiring_an_older_reading_keeps_another_devices_pending_alert() {
    let start = Instant::now();
    let settings = receipt_settings();
    let mut state = crate::State::default();
    state.finish_read(Ok(vec![device(50)]), &settings, start);
    let headset = Device { key: "headset".into(), name: "Headset".into(), ..device(10) };
    state.finish_read(Ok(vec![headset]), &settings, start + Duration::from_secs(60));
    let token = receipt(&state.alerts);

    state.expire_readings(&settings, start + Duration::from_secs(120));
    assert_eq!(state.devices.len(), 1);
    assert_eq!(state.devices[0].key, "headset");
    assert_eq!(receipt(&state.alerts), token);
    assert!(state.alerts.confirmed(&token).is_some());

    state.expire_readings(&settings, start + Duration::from_secs(180));
    assert!(state.devices.is_empty());
    assert!(state.alerts.notifications(&settings).is_empty());
    assert!(state.alerts.confirmed(&token).is_none());
}

fn device(percent: i32) -> Device {
    Device { key: "mouse".into(), name: "Mouse".into(), via: String::new(), percent, level: String::new(), detail: String::new(), charging: false, asleep: false, connected: true }
}
fn evaluate(alerts: &mut Alerts, devices: &[Device], seconds: u64) {
    alerts.evaluate_at(devices, &receipt_settings(), Instant::now() + Duration::from_secs(seconds));
}
fn receipt(alerts: &Alerts) -> String { alerts.event.as_ref().unwrap()["action"].as_str().unwrap().to_owned() }
fn confirm(alerts: &mut Alerts, instant: Instant) {
    let next = alerts.confirmed(&receipt(alerts)).expect("current receipt");
    alerts.commit_receipt(next, instant);
}

#[test] fn older_hosts_keep_legacy_notifications_and_persistent_deduplication() {
    let mut a = Alerts::default();
    let start = Instant::now();
    assert!(a.evaluate_at(&[device(20)], &json!({}), start));
    assert_eq!(a.notified.len(), 1);
    assert!(a.pending.is_empty());
    assert_eq!(a.event.as_ref().unwrap()["action"], Value::Null);
    let previous = a.event.clone();
    a.evaluate_at(&[device(19)], &json!({}), start + Duration::from_secs(60));
    assert_eq!(a.event, previous);
    let mut restored = Alerts { notified: a.notified.clone(), ..Alerts::default() };
    restored.evaluate_at(&[device(19)], &json!({}), start);
    assert!(restored.event.is_none());
}

#[test] fn discovery_is_not_delivery_and_pending_does_not_expire_in_quiet_mode() {
    let mut a = Alerts::default();
    evaluate(&mut a, &[device(20)], 0);
    let token = receipt(&a);
    assert!(a.notified.is_empty());
    a.event.as_mut().unwrap()["receivedAt"] = json!(now() - 600_000);
    assert_eq!(a.notifications(&receipt_settings()).len(), 1);
    evaluate(&mut a, &[device(19)], 60);
    assert_eq!(receipt(&a), token);
    assert!(a.notified.is_empty());
    confirm(&mut a, Instant::now());
    assert_eq!(a.notified.len(), 1);
    assert!(receipt(&a).starts_with("shown-low-battery:"));
    assert!(a.confirmed(&token).is_none());
}

#[test] fn reset_is_five_points_or_charging_not_threshold_jitter() {
    let mut a = Alerts::default();
    evaluate(&mut a, &[device(20)], 0);
    confirm(&mut a, Instant::now());
    evaluate(&mut a, &[device(24)], 11);
    assert_eq!(a.notified.len(), 1);
    evaluate(&mut a, &[device(25)], 12);
    assert!(a.notified.is_empty());
    evaluate(&mut a, &[device(20)], 13);
    assert!(!a.pending.is_empty());
    confirm(&mut a, Instant::now());
    evaluate(&mut a, &[Device { charging: true, ..device(10) }], 14);
    assert!(a.notified.is_empty());
}

#[test] fn failed_persistence_keeps_the_event_pending_for_retry() {
    let mut a = Alerts::default();
    evaluate(&mut a, &[device(20)], 0);
    let token = receipt(&a);
    assert!(a.acknowledge_with(&token, |_| Err("disk full".into())).is_err());
    assert!(a.notified.is_empty());
    assert_eq!(receipt(&a), token);
    assert!(a.acknowledge_with(&token, |_| Ok(())).unwrap());
    assert_eq!(a.notified.len(), 1);
}

#[test] fn late_receipt_cannot_confirm_replacement_or_recovered_devices() {
    let mut a = Alerts::default();
    evaluate(&mut a, &[device(5)], 0);
    let old = receipt(&a);
    evaluate(&mut a, &[Device { key: "other".into(), ..device(5) }], 1);
    assert!(a.confirmed(&old).is_none());
    let other = receipt(&a);
    evaluate(&mut a, &[], 2);
    assert!(a.confirmed(&other).is_none());
    assert!(a.notifications(&receipt_settings()).is_empty());
    evaluate(&mut a, &[device(5)], 3);
    assert_ne!(receipt(&a), old);
}

#[test] fn multiple_devices_are_confirmed_only_in_the_displayed_batch() {
    let devices: Vec<_> = (0..17).map(|i| Device { key: format!("d{i}"), ..device(10) }).collect();
    let mut a = Alerts::default();
    let start = Instant::now();
    for (i, count) in [8, 16, 17].into_iter().enumerate() {
        let instant = start + Duration::from_secs(i as u64 * 60);
        a.evaluate_at(&devices, &receipt_settings(), instant);
        assert_eq!(a.pending.len(), count - a.notified.len());
        confirm(&mut a, instant);
        assert_eq!(a.notified.len(), count);
    }
}

#[test] fn actual_deliveries_have_a_ten_second_gap() {
    let mut a = Alerts::default();
    let start = Instant::now();
    a.evaluate_at(&[device(5)], &receipt_settings(), start);
    confirm(&mut a, start);
    let devices = [device(5), Device {key:"other".into(), ..device(5)}];
    a.evaluate_at(&devices, &receipt_settings(), start + Duration::from_secs(9));
    assert!(a.pending.is_empty());
    a.evaluate_at(&devices, &receipt_settings(), start + Duration::from_secs(10));
    assert_eq!(a.pending.len(), 1);
    assert!(!a.notified.contains(&identity("other")));
}

#[test] fn persisted_confirmations_survive_restart_but_unshown_candidates_do_not_latch() {
    let mut a = Alerts::default();
    evaluate(&mut a, &[device(5)], 0);
    let mut restored = Alerts { notified: serde_json::from_value(serde_json::to_value(&a.notified).unwrap()).unwrap(), ..Alerts::default() };
    evaluate(&mut restored, &[device(5)], 0);
    assert_eq!(restored.pending.len(), 1);
    confirm(&mut a, Instant::now());
    let mut restored = Alerts { notified: serde_json::from_value(serde_json::to_value(&a.notified).unwrap()).unwrap(), ..Alerts::default() };
    evaluate(&mut restored, &[device(5)], 0);
    assert!(restored.event.is_none());
}

#[test] fn disabled_unknown_offline_asleep_or_charging_devices_do_not_alert() {
    for d in [device(-1), Device { connected:false, ..device(1) }, Device { asleep:true, ..device(1) }, Device { charging:true, ..device(1) }] {
        let mut a = Alerts::default(); evaluate(&mut a, &[d], 0); assert!(a.event.is_none());
    }
    let mut a = Alerts::default();
    a.evaluate_at(&[device(1)], &json!({"low-battery-alert":false}), Instant::now());
    assert!(a.event.is_none());
}

#[test] fn coarse_alerts_remain_approximate_and_bounded() {
    let devices: Vec<_> = (0..8).map(|i| Device { key:format!("long-{i}"), name:"长".repeat(80), level:"长".repeat(1024), ..device(10) }).collect();
    let mut a = Alerts::default();
    evaluate(&mut a, &devices, 0);
    let event = a.event.as_ref().unwrap();
    assert!(event["body"].as_str().unwrap().contains("≈10%"));
    assert!(event["body"].as_str().unwrap().len() <= 4096);
}

#[test] fn later_device_notifications_preserve_the_confirmed_batch_without_replaying_it() {
    let mut a = Alerts::default();
    let start = Instant::now();
    a.evaluate_at(&[device(10)], &receipt_settings(), start);
    let first_receipt = receipt(&a);
    confirm(&mut a, start);
    let first = a.notifications(&receipt_settings())[0].clone();
    let devices = [device(9), Device { key: "headset".into(), name: "Headset".into(), ..device(15) }];
    a.evaluate_at(&devices, &receipt_settings(), start + Duration::from_secs(60));
    let second_receipt = receipt(&a);
    let items = a.notifications(&receipt_settings());
    assert_eq!(items.len(), 2);
    assert_eq!(items[1], first);
    assert!(items[0]["body"].as_str().unwrap().contains("Headset"));
    assert!(!items[0]["body"].as_str().unwrap().contains("Mouse"));
    assert!(a.confirmed(&first_receipt).is_none());
    assert_eq!(a.pending, BTreeSet::from([identity("headset")]));
    assert!(a.acknowledge_with(&second_receipt, |_| Ok(())).unwrap());
    assert_eq!(a.notified.len(), 2);
    assert_eq!(a.notifications(&receipt_settings())[1], first);
    a.evaluate_at(&devices, &receipt_settings(), start + Duration::from_secs(120));
    assert_eq!(a.notifications(&receipt_settings()).len(), 2);
    assert!(a.pending.is_empty());
}

#[test] fn withdrawing_or_replacing_an_unshown_batch_keeps_confirmed_history() {
    let mut a = Alerts::default();
    let start = Instant::now();
    a.evaluate_at(&[device(10)], &receipt_settings(), start);
    confirm(&mut a, start);
    let first = a.notifications(&receipt_settings())[0].clone();
    a.evaluate_at(&[Device { key: "headset".into(), ..device(5) }], &receipt_settings(), start + Duration::from_secs(60));
    let withdrawn = receipt(&a);
    a.evaluate_at(&[Device { key: "keyboard".into(), ..device(5) }], &receipt_settings(), start + Duration::from_secs(120));
    assert_eq!(a.notifications(&receipt_settings()).len(), 2);
    assert!(a.confirmed(&withdrawn).is_none());
    let replacement = receipt(&a);
    a.evaluate_at(&[], &receipt_settings(), start + Duration::from_secs(180));
    assert!(a.confirmed(&replacement).is_none());
    assert_eq!(a.notifications(&receipt_settings()), vec![first]);
    assert_eq!(a.notified, BTreeSet::from([identity("mouse")]));
}

#[test] fn history_expires_independently_without_expiring_or_confirming_pending_events() {
    let mut a = Alerts::default();
    let start = Instant::now();
    a.evaluate_at(&[device(10)], &receipt_settings(), start);
    confirm(&mut a, start);
    a.evaluate_at(&[Device { key: "headset".into(), ..device(5) }], &receipt_settings(), start + Duration::from_secs(60));
    a.history.back_mut().unwrap()["receivedAt"] = json!(now() - 600_000);
    a.event.as_mut().unwrap()["receivedAt"] = json!(now() - 600_000);
    assert_eq!(a.notifications(&receipt_settings()).len(), 1);
    assert!(a.notifications(&json!({"low-battery-alert":false})).is_empty());
    a.evaluate_at(&[Device { key: "headset".into(), ..device(4) }], &receipt_settings(), start + Duration::from_secs(120));
    assert!(a.history.is_empty());
    assert_eq!(a.pending, BTreeSet::from([identity("headset")]));
    assert_eq!(a.notified, BTreeSet::from([identity("mouse")]));
}

#[test] fn history_discards_oldest_events_at_the_protocol_count_and_memory_bounds() {
    let mut a = Alerts::default();
    let start = Instant::now();
    for i in 0..105 {
        let instant = start + Duration::from_secs(i * 60);
        a.evaluate_at(&[Device { key: format!("d{i}"), ..device(10) }], &receipt_settings(), instant);
        confirm(&mut a, instant);
    }
    let items = a.notifications(&receipt_settings());
    assert_eq!(items.len(), 100);
    assert_eq!(items.iter().map(|v| v["id"].as_str().unwrap()).collect::<BTreeSet<_>>().len(), 100);
    assert_eq!(items.last(), a.history.front());
    for event in &mut a.history { event["body"] = json!("x".repeat(4096)); }
    a.evaluate_at(&[Device { key: "new".into(), ..device(10) }], &receipt_settings(), start + Duration::from_secs(7000));
    assert!(a.history.iter().map(|event| event.to_string().len()).sum::<usize>() <= 128 * 1024);
    assert!(a.history.len() < 99);
    assert!(receipt(&a).starts_with("ack-low-battery:"));
}

#[test] fn older_hosts_also_keep_previous_notifications_without_receipts() {
    let mut a = Alerts::default();
    let start = Instant::now();
    a.evaluate_at(&[device(10)], &json!({}), start);
    let first = a.notifications(&json!({}))[0].clone();
    a.evaluate_at(&[Device { key: "headset".into(), ..device(5) }], &json!({}), start + Duration::from_secs(60));
    let items = a.notifications(&json!({}));
    assert_eq!(items.len(), 2);
    assert_eq!(items[1], first);
    assert!(items.iter().all(|event| event["action"].is_null()));
    assert_eq!(a.notified.len(), 2);
}
