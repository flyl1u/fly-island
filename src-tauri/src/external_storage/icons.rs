//! Shell icons for file types, turned into PNG data URLs for the webview.
//!
//! The pixels come from the shell's extra-large image list (48 px), the same
//! source Explorer uses for its "large icons" view, so a handler's artwork
//! arrives whole instead of being cropped out of a bigger bitmap. Names are
//! resolved with `SHGFI_USEFILEATTRIBUTES`, which reads the type from the name
//! alone and never touches the files.
//!
//! The cache is the one `file_icons` already keeps for the shelf and the clipboard
//! window: it is bounded, and sharing it means a PDF costs one shell lookup for the
//! whole application instead of one per feature.

use std::{
    collections::HashMap,
    sync::OnceLock,
};

use crate::file_icons::FileIcons;

/// Key the webview uses for folders.
pub(crate) const FOLDER_KEY: &str = "__folder__";
/// Key for a file without a usable extension.
pub(crate) const FILE_KEY: &str = "__file__";

/// Bound on one request, so a folder full of odd extensions cannot flood the cache.
const MAX_KEYS: usize = 64;

fn icons() -> &'static FileIcons {
    static ICONS: OnceLock<FileIcons> = OnceLock::new();
    ICONS.get_or_init(FileIcons::default)
}

/// Icons for `keys`: `__folder__`, `__file__`, or a bare extension such as `pdf`.
pub(crate) fn icons_for(keys: &[String]) -> HashMap<String, String> {
    let mut result = HashMap::new();
    for key in keys.iter().take(MAX_KEYS) {
        let key = normalize_key(key);
        if result.contains_key(&key) {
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
    if key == FOLDER_KEY {
        // A folder's icon does not depend on a path; the shelf ignores the name
        // when `is_dir` is set.
        return icons().icon("", true, false);
    }
    if key == FILE_KEY {
        // A name with no extension keys the generic file icon.
        return icons().icon("file", false, false);
    }
    icons().icon(&format!("file.{key}"), false, false)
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

    /// `.txt` is registered on every Windows install, so this never depends on an
    /// optional handler being present; one request keeps the shell call count at one.
    #[test]
    fn a_registered_type_renders_a_png_data_url() {
        let map = icons_for(&["txt".to_string()]);
        let value = map.get("txt").expect("txt icon");
        assert!(value.starts_with("data:image/png;base64,"), "unexpected icon: {value}");
        assert!(value.len() > 200);
        // The second call comes from the shared cache but must be identical.
        assert_eq!(icons_for(&["txt".to_string()]).get("txt"), Some(value));
    }
}
