//! Shell icons for file types, turned into PNG data URLs for the webview.
//!
//! The pixels come from the shell's extra-large image list (48 px), the same
//! source Explorer uses for its "large icons" view, so a handler's artwork
//! arrives whole instead of being cropped out of a bigger bitmap. Names are
//! resolved with `SHGFI_USEFILEATTRIBUTES`, which reads the type from the name
//! alone and never touches the files. Results are cached per extension because
//! the island asks again for every folder.

use base64::{engine::general_purpose::STANDARD, Engine as _};
use std::{
    collections::HashMap,
    sync::{Mutex, OnceLock},
};

use crate::win32::icon::{shell_icon, IconPixels, ShellIconSource};

/// Key the webview uses for folders.
pub(crate) const FOLDER_KEY: &str = "__folder__";
/// Key for a file without a usable extension.
pub(crate) const FILE_KEY: &str = "__file__";

/// Bound on one request, so a folder full of odd extensions cannot flood the cache.
const MAX_KEYS: usize = 64;

fn cache() -> &'static Mutex<HashMap<String, String>> {
    static CACHE: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Icons for `keys`: `__folder__`, `__file__`, or a bare extension such as `pdf`.
pub(crate) fn icons_for(keys: &[String]) -> HashMap<String, String> {
    let mut result = HashMap::new();
    for key in keys.iter().take(MAX_KEYS) {
        let key = normalize_key(key);
        if key.is_empty() || result.contains_key(&key) {
            continue;
        }
        if let Some(data) = icon_for(&key) {
            result.insert(key, data);
        }
    }
    result
}

/// A key is an extension, so `PDF`, `.pdf` and `pdf` share one cached icon.
fn normalize_key(key: &str) -> String {
    if key == FOLDER_KEY || key == FILE_KEY {
        return key.to_string();
    }
    let trimmed = key.trim_start_matches('.').to_lowercase();
    let usable = !trimmed.is_empty()
        && trimmed.len() <= 16
        && trimmed.chars().all(|character| character.is_ascii_alphanumeric());
    if usable { trimmed } else { FILE_KEY.to_string() }
}

fn icon_for(key: &str) -> Option<String> {
    if let Ok(guard) = cache().lock() {
        if let Some(hit) = guard.get(key) {
            return Some(hit.clone());
        }
    }
    let rendered = render(key)?;
    if let Ok(mut guard) = cache().lock() {
        guard.insert(key.to_string(), rendered.clone());
    }
    Some(rendered)
}

/// The shell icon for `key` as a PNG data URL.
fn render(key: &str) -> Option<String> {
    let (name, source) = if key == FOLDER_KEY {
        ("folder".to_string(), ShellIconSource::Folder)
    } else if key == FILE_KEY {
        ("file".to_string(), ShellIconSource::FileType)
    } else {
        (format!("file.{key}"), ShellIconSource::FileType)
    };
    let png = encode_png(&shell_icon(&name, source)?)?;
    Some(format!("data:image/png;base64,{}", STANDARD.encode(png)))
}

fn encode_png(icon: &IconPixels) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let mut encoder = png::Encoder::new(&mut out, icon.width, icon.height);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    let mut writer = encoder.write_header().ok()?;
    writer.write_image_data(&icon.rgba).ok()?;
    writer.finish().ok()?;
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_are_normalised_to_bare_extensions() {
        assert_eq!(normalize_key("PDF"), "pdf");
        assert_eq!(normalize_key(".docx"), "docx");
        assert_eq!(normalize_key(FOLDER_KEY), FOLDER_KEY);
        assert_eq!(normalize_key(FILE_KEY), FILE_KEY);
        assert_eq!(normalize_key(""), FILE_KEY);
        assert_eq!(normalize_key("tar.gz"), FILE_KEY);
        assert_eq!(normalize_key("verylongextension"), FILE_KEY);
    }

    #[test]
    fn known_types_render_a_png_data_url() {
        let map = icons_for(&["pdf".to_string(), FOLDER_KEY.to_string()]);
        assert_eq!(map.len(), 2);
        for value in map.values() {
            assert!(value.starts_with("data:image/png;base64,"), "unexpected icon: {value}");
            assert!(value.len() > 200);
        }
        // The second call comes from the cache but must be identical.
        assert_eq!(icons_for(&["pdf".to_string()]).get("pdf"), map.get("pdf"));
    }
}
