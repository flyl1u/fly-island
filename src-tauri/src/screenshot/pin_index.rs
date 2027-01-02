//! Pure persistent pin index model and updates (stored at app_data/pinned-images/pins-index.json).

use std::collections::HashSet;
use serde::{Deserialize, Serialize};

pub(crate) const MAX_PERSISTENT_PINS: usize = 80;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PinRecord {
    pub(crate) label: String,
    pub(crate) path: String,
    pub(crate) x: i32,
    pub(crate) y: i32,
    pub(crate) width: u32,
    pub(crate) height: u32,
    pub(crate) opacity: f32,
    pub(crate) topmost: bool,
    pub(crate) shadow: bool,
    pub(crate) hidden: bool,
    pub(crate) text: Option<String>,
}

pub(crate) fn normalize_opacity(value: f32) -> f32 {
    if value.is_finite() { value.clamp(0.3, 1.0) } else { 1.0 }
}

pub(crate) fn upsert(items: &mut Vec<PinRecord>, record: PinRecord) {
    if let Some(existing) = items.iter_mut().find(|item| item.label == record.label) {
        *existing = record;
    } else {
        items.push(record);
    }
    items.truncate(MAX_PERSISTENT_PINS);
}

pub(crate) fn remove(items: &mut Vec<PinRecord>, label: &str) -> Option<PinRecord> {
    let index = items.iter().position(|item| item.label == label)?;
    Some(items.remove(index))
}

pub(crate) fn update_geometry(items: &mut [PinRecord], label: &str, x: i32, y: i32, width: u32, height: u32) -> bool {
    let Some(item) = items.iter_mut().find(|entry| entry.label == label) else { return false; };
    if item.x == x && item.y == y && item.width == width && item.height == height { return false; }
    item.x = x; item.y = y; item.width = width; item.height = height;
    true
}

/// Only `pin-*.png` files under our own folder that are absent from the live index may be removed.
pub(crate) fn orphan_png_names(disk_names: Vec<String>, referenced: &HashSet<String>) -> Vec<String> {
    disk_names.into_iter().filter(|name| {
        name.starts_with("pin-") && name.ends_with(".png") && !referenced.contains(name)
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record(label: &str, path: &str) -> PinRecord {
        PinRecord { label: label.into(), path: path.into(), x: 10, y: 20, width: 300, height: 200,
            opacity: 1.0, topmost: true, shadow: false, hidden: false, text: None }
    }

    #[test]
    fn index_updates_and_orphan_cleanup_never_touch_referenced_images() {
        assert_eq!(normalize_opacity(4.0), 1.0);
        assert_eq!(normalize_opacity(0.1), 0.3);
        assert_eq!(normalize_opacity(f32::NAN), 1.0);
        let mut items = vec![record("a", "D:/p/pin-1.png")];
        let mut moved = record("a", "D:/p/pin-1.png");
        moved.x = 99;
        upsert(&mut items, moved);
        assert_eq!(items.len(), 1);
        assert!(!update_geometry(&mut items, "a", 99, 20, 300, 200));
        assert!(update_geometry(&mut items, "a", 120, 20, 300, 200));
        assert!(!update_geometry(&mut items, "a", 120, 20, 300, 200));
        assert!(remove(&mut items, "a").is_some());
        let orphans = orphan_png_names(vec!["pin-1.png".into(), "pin-2.png".into(), "pins-index.json".into(), "other.txt".into()],
            &HashSet::from(["pin-1.png".to_string()]));
        assert_eq!(orphans, vec!["pin-2.png".to_string()]);
    }
}
