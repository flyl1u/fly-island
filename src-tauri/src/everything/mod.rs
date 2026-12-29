//! Search backing for the Disk Management plugin's search box.
//!
//! The island asks the *locally installed* Everything (voidtools) through its
//! IPC window and shows the returned full paths. Everything owns the index; we
//! only read it. Opening or revealing a hit uses the host's normal opener, and
//! the path is validated as an absolute Windows path first.

#[cfg(test)]
mod tests;
mod ipc;

use serde::Serialize;

/// One hit as shown in the island. All metadata comes from Everything's index.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EverythingHit {
    pub path: String,
    pub name: String,
    pub is_dir: bool,
    /// Size in bytes; folders and unknown sizes stay 0.
    pub size: u64,
    /// Last-modified time as Unix milliseconds; 0 when unknown.
    pub modified_ms: i64,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EverythingSnapshot {
    pub results: Vec<EverythingHit>,
    /// Total number of hits Everything found, before our result limit.
    pub total: u32,
}

/// Only real `X:\...` paths may be handed to the shell opener.
fn absolute_path(path: &str) -> Result<&str, String> {
    let mut chars = path.chars();
    let drive = chars.next();
    let colon = chars.next();
    let slash = chars.next();
    if !drive.is_some_and(|ch| ch.is_ascii_alphabetic())
        || colon != Some(':')
        || !matches!(slash, Some('\\') | Some('/'))
        || path.chars().any(char::is_control)
        || (!chars.as_str().is_empty()
            && !chars.as_str().split(['\\', '/']).all(crate::external_storage::entries::valid_name))
    {
        return Err("Invalid absolute path".to_string());
    }
    Ok(path)
}

#[tauri::command]
pub(crate) async fn everything_search(
    query: String,
    max_results: Option<u32>,
) -> Result<EverythingSnapshot, String> {
    let limit = max_results.unwrap_or(30).clamp(1, ipc::MAX_RESULTS);
    crate::external_storage::blocking(move || {
        let (total, results) = ipc::search(&query, limit)?;
        Ok(EverythingSnapshot { results, total })
    })
    .await
}

#[tauri::command]
pub(crate) async fn everything_open_path(path: String) -> Result<(), String> {
    crate::external_storage::blocking(move || {
        let target = absolute_path(&path)?;
        tauri_plugin_opener::open_path(target, None::<&str>)
            .map_err(|error| format!("Cannot open the file: {error}"))
    })
    .await
}

#[tauri::command]
pub(crate) async fn everything_reveal_path(path: String) -> Result<(), String> {
    crate::external_storage::blocking(move || {
        let target = absolute_path(&path)?;
        tauri_plugin_opener::reveal_item_in_dir(target)
            .map_err(|error| format!("Cannot show the file in its folder: {error}"))
    })
    .await
}

macro_rules! tauri_commands {
    ($next:ident [$($done:tt)*] $($rest:tt)*) => {
        $next!([$($done)*
            crate::everything::everything_search,
            crate::everything::everything_open_path,
            crate::everything::everything_reveal_path,
        ] $($rest)*)
    };
}
pub(crate) use tauri_commands;
