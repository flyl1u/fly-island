use super::*;
use fly_island_plugin_sdk::json;

fn device(key: &str, percent: i32) -> Device {
    crate::reader::parse(json!([{"key":key,"name":key,"percent":percent}]).to_string().as_bytes()).unwrap().remove(0)
}

#[test] fn missed_devices_keep_last_reading_and_expire_by_elapsed_time() {
    let mut cache = Readings::default();
    let mut displayed = Vec::new();
    let start = Instant::now();
    cache.update(&mut displayed, vec![device("mouse", 57)], start);
    for seconds in [1, 2, 3, 30, 60, 119] {
        cache.update(&mut displayed, vec![], start + Duration::from_secs(seconds));
        assert_eq!(displayed[0].percent, 57);
        assert!(cache.stale("mouse"));
    }
    assert!(!cache.expire(&mut displayed, start + Duration::from_secs(120)));
    assert!(displayed.is_empty());
    assert!(cache.seen.is_empty() && cache.stale.is_empty());
}

#[test] fn partial_results_refresh_only_the_devices_they_contain() {
    let mut cache = Readings::default();
    let mut displayed = Vec::new();
    let start = Instant::now();
    cache.update(&mut displayed, vec![device("mouse", 57), device("keyboard", 21)], start);
    cache.update(&mut displayed, vec![device("keyboard", 20)], start + Duration::from_secs(60));
    assert!(cache.stale("mouse") && !cache.stale("keyboard"));
    cache.expire(&mut displayed, start + Duration::from_secs(120));
    assert_eq!(displayed.len(), 1);
    assert_eq!(displayed[0].key, "keyboard");
    assert_eq!(displayed[0].percent, 20);
    cache.update(&mut displayed, vec![device("mouse", 55)], start + Duration::from_secs(121));
    assert!(!cache.stale("mouse"));
    assert_eq!(displayed[0].percent, 55);
}

#[test] fn returning_device_clears_failure_and_restarts_its_own_deadline() {
    let mut cache = Readings::default();
    let mut displayed = Vec::new();
    let start = Instant::now();
    cache.update(&mut displayed, vec![device("mouse", 57)], start);
    cache.update(&mut displayed, vec![], start + Duration::from_secs(60));
    cache.update(&mut displayed, vec![device("mouse", 56)], start + Duration::from_secs(90));
    assert!(!cache.stale("mouse"));
    assert!(!cache.expire(&mut displayed, start + Duration::from_secs(209)));
    assert!(cache.expire(&mut displayed, start + Duration::from_secs(210)));
}

#[test] fn device_churn_does_not_exceed_the_reader_bound() {
    let mut cache = Readings::default();
    let mut displayed = Vec::new();
    let start = Instant::now();
    cache.update(&mut displayed, (0..256).map(|i| device(&format!("old{i}"), 50)).collect(), start);
    cache.update(&mut displayed, (0..256).map(|i| device(&format!("new{i}"), 60)).collect(), start);
    assert_eq!(displayed.len(), 256);
    assert_eq!(cache.seen.len(), 256);
    assert!(displayed.iter().all(|device| device.key.starts_with("new")));
}
