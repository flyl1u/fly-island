//! Synced lyrics for the music page. Windows' media session gives the playing track's title,
//! artist, album and duration but no lyrics, so they are looked up: first in a folder of .lrc
//! files the user keeps (local.rs), then, only when the user turned online lyrics on, on LRCLIB
//! (lrclib.rs) and, when the user also turned Chinese sources on, on Kugou (kugou.rs) and
//! NetEase (netease.rs), which are unofficial. Online answers, and "not found", are cached in
//! `lyrics-cache/` in the app data folder, so a track is asked for once. The text is returned as
//! LRC, with the translation as a second LRC when the source has one; the island parses both.

mod applemusic;
mod ttml;
mod artist_match;
mod found;
mod krc;
mod kugou;
mod kugou_cache;
mod local;
mod lrclib;
mod lxmusic;
pub(crate) use lxmusic::is_player as is_lx_music_player;
mod matching;
mod netease;
mod online;
mod qqmusic;
mod qrc_cipher;
mod scoring;
mod search;
mod soda_cache;
mod soda_lmdb;
mod soda_msgpack;
mod word_formats;

use std::{
    fs,
    future::Future,
    path::{Path, PathBuf},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use found::FoundLyrics;
use matching::{cache_key, named_in_simplified, stable_hash, traditional_chars};
use crate::win32::chinese::to_simplified;

const CACHE_DIR_NAME: &str = "lyrics-cache";
const APPLE_TOKEN_CHANGED: &str = "apple-music-token-changed";
/// A track no source had lyrics for is asked about again after a week.
const MISSING_TTL: Duration = Duration::from_secs(7 * 24 * 60 * 60);
/// Cache format version; bumping invalidates older negative (`lrc: None`) entries while keeping
/// cached lyrics intact.
const CURRENT_SCHEMA_VERSION: u32 = 5;
/// Past this many cached tracks, the oldest are removed.
const MAX_CACHED: usize = 2000;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsQuery {
    title: String,
    #[serde(default)]
    artist: String,
    #[serde(default)]
    album: String,
    #[serde(default)]
    duration_ms: i64,
    /// The user's folder of .lrc files; empty when none is set.
    #[serde(default)]
    folder: String,
    /// Whether LRCLIB may be asked.
    #[serde(default)]
    online: bool,
    /// Whether Kugou and NetEase may be asked too (only with `online`).
    #[serde(default)]
    chinese: bool,
    /// The song id a player plugin gives, such as `NCM-487885426` (MediaState::track_id).
    #[serde(default)]
    track_id: Option<String>,
    /// SMTC AUMID/process name; absent in older frontends.
    #[serde(default)]
    source_app_id: Option<String>,
    #[serde(default)]
    lx_enabled: bool,
    /// The port of LX Music's local open-api; the player's default when absent and enabled.
    #[serde(default)]
    lx_port: Option<u16>,
    /// Skip the local API after the frontend's bounded LX wait; online preferences still apply.
    #[serde(default)]
    lx_fallback: bool,
    #[serde(default)]
    word_fill: bool,
    #[serde(default)]
    apple_music: bool,
}

impl LyricsQuery {
    fn lx_local_port(&self) -> Option<u16> {
        let port = self.lx_port.unwrap_or(lxmusic::DEFAULT_PORT);
        (self.lx_enabled && !self.lx_fallback && port != 0
            && lxmusic::is_player(self.source_app_id.as_deref())).then_some(port)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Lyrics {
    /// "local", "lrclib", "kugou", "netease" or "lxmusic".
    source: &'static str,
    /// Synced lyrics in LRC format.
    lrc: String,
    /// The translation of the same lines, in LRC, when the source has one.
    translation: Option<String>,
    /// The song's length as the source lists it, when known.
    duration_ms: Option<i64>,
}

/// One cached online answer: lyrics, or no `lrc` when no source had any. Entries written before
/// Chinese sources existed have neither `source` nor `translation` and came from LRCLIB.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CacheEntry {
    key: String,
    lrc: Option<String>,
    #[serde(default)]
    source: Option<String>,
    #[serde(default)]
    translation: Option<String>,
    /// Written by a version that keeps Kugou's word times; older Kugou entries are fetched again.
    #[serde(default)]
    word_times: bool,
    /// The source's length for the song, when it listed one.
    #[serde(default)]
    duration_ms: Option<i64>,
    /// Written by a version that keeps the length; older entries with lyrics are fetched again.
    #[serde(default)]
    durations: bool,
    fetched_at: u64,
    #[serde(default)]
    schema_version: u32,
}

/// An online answer: the source and its lyrics.
type Answer = (&'static str, FoundLyrics);

fn source_name(name: &str) -> &'static str {
    match name {
        "kugou" => "kugou",
        "netease" => "netease",
        "qqmusic" => "qqmusic",
        "applemusic" => "applemusic",
        "lxmusic" => "lxmusic",
        "soda" => "soda",
        _ => "lrclib",
    }
}

fn now_secs() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |time| time.as_secs())
}

fn cache_path(dir: &Path, key: &str) -> PathBuf {
    dir.join(format!("{:016x}.json", stable_hash(key)))
}

/// The cached answer for `key`: `Some(Some(..))`, `Some(None)` for a recent "not found", or
/// `None` when nothing usable is cached.
fn read_cache(dir: &Path, key: &str, now: u64) -> Option<Option<Answer>> {
    let entry: CacheEntry = serde_json::from_str(&fs::read_to_string(cache_path(dir, key)).ok()?).ok()?;
    if entry.key != key {
        return None;
    }
    match entry.lrc {
        Some(_) if entry.source.as_deref() == Some("kugou") && !entry.word_times => None,
        Some(_) if !entry.durations => None,
        Some(lrc) => {
            let source = source_name(entry.source.as_deref().unwrap_or_default());
            Some(Some((source, FoundLyrics { lrc, translation: entry.translation, duration_ms: entry.duration_ms })))
        }
        None if entry.schema_version >= CURRENT_SCHEMA_VERSION
            && now.saturating_sub(entry.fetched_at) < MISSING_TTL.as_secs() => Some(None),
        None => None,
    }
}

fn is_fresh_cache(dir: &Path, key: &str, now: u64) -> bool {
    fs::read_to_string(cache_path(dir, key)).ok()
        .and_then(|text| serde_json::from_str::<CacheEntry>(&text).ok())
        .is_some_and(|entry| entry.key == key && entry.schema_version >= 3
            // Negative entries written before schema v5 may have been polluted by partial
            // failures or stale SMTC durations; re-check them while keeping all positive entries.
            && (entry.schema_version >= CURRENT_SCHEMA_VERSION || entry.lrc.is_some())
            && (entry.lrc.as_ref().is_some_and(|text| text.contains('<')) || now.saturating_sub(entry.fetched_at) < MISSING_TTL.as_secs()))
}

async fn fetch_cached_online<F, Fut>(
    cache_dir: &Path,
    key: &str,
    legacy_key: &str,
    duration_ms: i64,
    apple_allowed: bool,
    now: u64,
    fetch_online: F,
) -> Result<Option<Answer>, String>
where
    F: FnOnce() -> Fut,
    Fut: Future<Output = Result<Option<Answer>, String>>,
{
    let cached = read_cache(cache_dir, key, now).or_else(|| read_cache(cache_dir, legacy_key, now))
        .filter(|answer| apple_allowed || !matches!(answer, Some(("applemusic", _))));
    let fresh = is_fresh_cache(cache_dir, key, now);
    if fresh && cached.is_some() {
        return Ok(cached.flatten());
    }
    match fetch_online().await {
        Ok(Some(fetched)) => {
            write_cache(cache_dir, key, Some(&fetched), now);
            Ok(Some(fetched))
        }
        Ok(None) => {
            let fallback = cached.flatten();
            // Without a known duration, search/scoring may be incomplete; skip long-term miss cache.
            if fallback.is_none() && duration_ms > 0 {
                write_cache(cache_dir, key, None, now);
            }
            Ok(fallback)
        }
        Err(error) => match cached.flatten() {
            Some(fallback) => Ok(Some(fallback)),
            None => Err(error),
        },
    }
}

fn write_cache(dir: &Path, key: &str, answer: Option<&Answer>, now: u64) {
    if fs::create_dir_all(dir).is_err() {
        return;
    }
    let entry = CacheEntry {
        key: key.to_string(),
        lrc: answer.map(|(_, found)| found.lrc.clone()),
        source: answer.map(|(source, _)| (*source).to_string()),
        translation: answer.and_then(|(_, found)| found.translation.clone()),
        word_times: true,
        duration_ms: answer.and_then(|(_, found)| found.duration_ms),
        durations: true,
        fetched_at: now,
        schema_version: CURRENT_SCHEMA_VERSION,
    };
    if let Ok(text) = serde_json::to_string(&entry) {
        let _ = fs::write(cache_path(dir, key), text);
    }
    prune_cache(dir, MAX_CACHED);
}

/// Removes the oldest cache files until at most `keep` are left.
fn prune_cache(dir: &Path, keep: usize) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut files: Vec<(SystemTime, PathBuf)> = entries
        .flatten()
        .filter_map(|entry| Some((entry.metadata().ok()?.modified().ok()?, entry.path())))
        .collect();
    if files.len() <= keep {
        return;
    }
    files.sort();
    for (_, path) in &files[..files.len() - keep] {
        let _ = fs::remove_file(path);
    }
}

/// Lyrics as shown: clean trailing artist/title metadata across sources, and convert
/// traditional Chinese lyrics to simplified when the track is named in simplified.
fn for_display(source: &'static str, found: FoundLyrics, title: &str, artist: &str) -> Lyrics {
    let normalize = |text: String| {
        let simplified = if named_in_simplified(title, artist) && traditional_chars(&text) > 2 {
            to_simplified(&text).unwrap_or(text)
        } else {
            text
        };
        found::clean_lrc(&simplified, title, artist)
    };
    let translation = found.translation.map(normalize).filter(|text| !text.trim().is_empty());
    Lyrics { source, lrc: normalize(found.lrc), translation, duration_ms: found.duration_ms }
}

/// Synced lyrics for the playing track, or null when none were found. Errors only when no
/// source could be reached; that answer is not cached, so the next track change asks again.
#[tauri::command]
pub async fn get_lyrics(app: AppHandle, query: LyricsQuery) -> Result<Option<Lyrics>, String> {
    if query.title.trim().is_empty() {
        return Ok(None);
    }
    let folder = query.folder.trim().to_string();
    if !folder.is_empty() {
        let (title, artist) = (query.title.clone(), query.artist.clone());
        let found = tauri::async_runtime::spawn_blocking(move || local::find(Path::new(&folder), &title, &artist))
            .await
            .map_err(|error| format!("Failed to join the lyrics folder search: {error}"))?;
        if let Some(lrc) = found {
            return Ok(Some(for_display("local", FoundLyrics { lrc, translation: None, duration_ms: None }, &query.title, &query.artist)));
        }
    }
    if let Some(port) = query.lx_local_port() {
        let playing = scoring::Playing { title: &query.title, artist: &query.artist, album: &query.album, duration_ms: query.duration_ms };
        // Bound each local attempt so a silent player cannot postpone the online fallback.
        return tokio::time::timeout(Duration::from_millis(800), lxmusic::fetch(&playing, port)).await
            .map_err(|_| "LX Music lyrics request timed out".to_string())?.map(|answer|
            answer.map(|(found, _)| for_display("lxmusic", found, &query.title, &query.artist)));
    }
    // Native client caches precede online caches, so a newly downloaded word-timed lyric wins.
    if query.chinese {
        let (title, artist, duration) = (query.title.clone(), query.artist.clone(), query.duration_ms);
        let player = query.source_app_id.as_deref().unwrap_or_default().to_ascii_lowercase();
        let native = tauri::async_runtime::spawn_blocking(move || {
            if player.contains("kugou") { kugou_cache::read(&title, &artist, duration).map(|found| ("kugou", found)) }
            else if player.contains("sodamusic") || player.contains("汽水") { soda_cache::read(&title, &artist, duration).map(|found| ("soda", found)) }
            else { None }
        }).await.map_err(|error| format!("Failed to join native lyrics lookup: {error}"))?;
        if let Some((source, found)) = native { return Ok(Some(for_display(source, found, &query.title, &query.artist))); }
    }
    if !query.online {
        return Ok(None);
    }
    let cache_dir = app.path().app_data_dir().map_err(|error| error.to_string())?.join(CACHE_DIR_NAME);
    // A miss with LRCLIB alone says nothing about the Chinese sources.
    let mut key = cache_key(&query.title, &query.artist, query.duration_ms);
    if query.chinese {
        key.push_str("\u{1f}cn");
    }
    let apple_allowed = query.apple_music && applemusic::read_token().is_some();
    if query.apple_music {
        // Account/storefront changes must not reuse another token's positive or negative cache.
        let fingerprint = applemusic::read_token().map(|token| {
            ring::digest::digest(&ring::digest::SHA256, token.as_bytes()).as_ref().iter()
                .map(|byte| format!("{byte:02x}")).collect::<String>()
        }).unwrap_or_else(|| "no-token".into());
        key.push_str(&format!("\u{1f}apple-v2:{fingerprint}"));
    }
    let legacy_key = key.clone();
    // Preserve the old key for fallback; scope new entries to the actual recording and player id.
    key.push_str(&format!("\u{1f}{}\u{1f}{}\u{1f}{}", query.title, query.source_app_id.as_deref().unwrap_or_default(), query.track_id.as_deref().unwrap_or_default()));
    if query.word_fill { key.push_str("\u{1f}words"); }
    let now = now_secs();
    let answer = fetch_cached_online(&cache_dir, &key, &legacy_key, query.duration_ms, apple_allowed, now, || {
        online::fetch(&query)
    })
    .await?;
    Ok(answer.map(|(source, found)| for_display(source, found, &query.title, &query.artist)))
}

#[tauri::command]
pub async fn set_apple_music_token(app: AppHandle, token: String) -> Result<(), String> {
    applemusic::write_token(&token)?;
    use tauri::Emitter;
    app.emit(APPLE_TOKEN_CHANGED, ()).map_err(|error| error.to_string())
}
#[tauri::command]
pub async fn clear_apple_music_token(app: AppHandle) -> Result<(), String> {
    applemusic::clear_token()?;
    use tauri::Emitter;
    app.emit(APPLE_TOKEN_CHANGED, ()).map_err(|error| error.to_string())
}
#[tauri::command]
pub async fn has_apple_music_token() -> bool { applemusic::read_token().is_some() }

/// This module's Tauri commands, chained into `lib.rs`'s `generate_handler!`.
macro_rules! tauri_commands {
    ($next:ident [$($done:tt)*] $($rest:tt)*) => {
        $next!([$($done)*
            crate::lyrics::get_lyrics,
            crate::lyrics::set_apple_music_token,
            crate::lyrics::clear_apple_music_token,
            crate::lyrics::has_apple_music_token,
        ] $($rest)*)
    };
}
pub(crate) use tauri_commands;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lx_local_api_requires_an_explicit_opt_in_and_a_valid_lx_session() {
        let mut query: LyricsQuery = serde_json::from_value(serde_json::json!({
            "title": "Song", "sourceAppId": "cn.toside.music.desktop.netease", "lxPort": 4242,
        })).unwrap();
        assert_eq!(query.lx_local_port(), None);
        query.lx_enabled = true;
        assert_eq!(query.lx_local_port(), Some(4242));
        query.lx_port = Some(0);
        assert_eq!(query.lx_local_port(), None);
        query.lx_port = None;
        assert_eq!(query.lx_local_port(), Some(lxmusic::DEFAULT_PORT));
        query.lx_fallback = true;
        assert_eq!(query.lx_local_port(), None);
        query.lx_fallback = false;
        query.source_app_id = Some("cloudmusic.exe".into());
        assert_eq!(query.lx_local_port(), None);
    }

    fn found(lrc: &str, translation: Option<&str>) -> FoundLyrics {
        FoundLyrics { lrc: lrc.into(), translation: translation.map(Into::into), duration_ms: None }
    }

    #[test]
    fn the_cache_keeps_lyrics_with_their_source_and_recent_misses() {
        let dir = std::env::temp_dir().join(format!("fly-island-lyrics-cache-{}", std::process::id()));
        let now = 1_800_000_000;
        assert_eq!(read_cache(&dir, "a", now), None);
        write_cache(&dir, "a", Some(&("kugou", found("[00:01.00]x", Some("[00:01.00]译")))), now);
        write_cache(&dir, "b", None, now);
        assert_eq!(read_cache(&dir, "a", now + 999_999_999), Some(Some(("kugou", found("[00:01.00]x", Some("[00:01.00]译"))))));
        assert_eq!(read_cache(&dir, "b", now + 60), Some(None));
        // A miss is asked about again after a week.
        assert_eq!(read_cache(&dir, "b", now + MISSING_TTL.as_secs()), None);
        // Entries without a source came from LRCLIB.
        fs::write(cache_path(&dir, "old"), r#"{"key":"old","lrc":"[00:01.00]y","durations":true,"fetchedAt":1}"#).unwrap();
        assert_eq!(read_cache(&dir, "old", now), Some(Some(("lrclib", found("[00:01.00]y", None)))));
        // The song's length is kept; lyrics cached before lengths were are fetched again.
        let timed = FoundLyrics { duration_ms: Some(246_000), ..found("[00:01.00]t", None) };
        write_cache(&dir, "t", Some(&("netease", timed.clone())), now);
        assert_eq!(read_cache(&dir, "t", now), Some(Some(("netease", timed))));
        fs::write(cache_path(&dir, "untimed"), r#"{"key":"untimed","lrc":"[00:01.00]u","source":"netease","fetchedAt":1}"#).unwrap();
        assert_eq!(read_cache(&dir, "untimed", now), None);
        // Kugou lyrics cached before word times were kept are fetched again.
        fs::write(cache_path(&dir, "k"), r#"{"key":"k","lrc":"[00:01.00]z","source":"kugou","fetchedAt":1}"#).unwrap();
        assert_eq!(read_cache(&dir, "k", now), None);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn traditional_lyrics_are_shown_simplified_for_a_track_named_in_simplified() {
        let lrc = "[00:31.50] 劃一根火柴 將慵倦的夜點亮";
        let shown = for_display("lrclib", found(lrc, Some("[00:31.50] 劃一根火柴 將慵倦的夜點亮")), "余香", "张小九");
        assert_eq!(shown.lrc, "[00:31.50] 划一根火柴 将慵倦的夜点亮");
        assert_eq!(shown.translation.as_deref(), Some("[00:31.50] 划一根火柴 将慵倦的夜点亮"));
        assert_eq!(for_display("lrclib", found(lrc, None), "餘香", "張小九").lrc, lrc);
    }

    #[test]
    fn pruning_keeps_the_newest_files() {
        let dir = std::env::temp_dir().join(format!("fly-island-lyrics-prune-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        for name in ["1", "2", "3"] {
            fs::write(dir.join(name), name).unwrap();
            std::thread::sleep(Duration::from_millis(20));
        }
        prune_cache(&dir, 2);
        let mut left: Vec<String> = fs::read_dir(&dir).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into()).collect();
        left.sort();
        assert_eq!(left, ["2", "3"]);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn schema_v5_invalidates_old_negative_cache_keeps_positive_and_skips_zero_duration_or_err() {
        let dir = std::env::temp_dir().join(format!("fly-island-lyrics-v5-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let now = 1_800_000_000;
        // v4 negative cache is invalidated and re-fetched.
        fs::write(
            cache_path(&dir, "neg-v4"),
            format!(r#"{{"key":"neg-v4","lrc":null,"source":null,"wordTimes":true,"durations":true,"fetchedAt":{now},"schemaVersion":4}}"#),
        ).unwrap();
        assert!(!is_fresh_cache(&dir, "neg-v4", now));
        assert_eq!(read_cache(&dir, "neg-v4", now), None);
        // v4 positive cache is preserved and reused without re-fetching.
        fs::write(
            cache_path(&dir, "pos-v4"),
            format!(r#"{{"key":"pos-v4","lrc":"[00:01.00]ok","source":"qqmusic","wordTimes":true,"durations":true,"fetchedAt":{now},"schemaVersion":4}}"#),
        ).unwrap();
        assert!(is_fresh_cache(&dir, "pos-v4", now));
        let reused = tauri::async_runtime::block_on(fetch_cached_online(&dir, "pos-v4", "pos-v4", 200_000, false, now, || async {
            panic!("positive v4 cache must be reused without fetching online")
        })).unwrap();
        assert!(reused.is_some());
        // duration_ms == 0 miss is NOT persisted to disk negative cache.
        let zero_miss = tauri::async_runtime::block_on(fetch_cached_online(&dir, "zero-dur", "zero-dur", 0, false, now, || async {
            Ok(None)
        })).unwrap();
        assert!(zero_miss.is_none());
        assert!(!cache_path(&dir, "zero-dur").exists());
        // Err is NEVER persisted to disk cache.
        let errored = tauri::async_runtime::block_on(fetch_cached_online(&dir, "err-key", "err-key", 200_000, false, now, || async {
            Err("upstream timeout".into())
        }));
        assert!(errored.is_err());
        assert!(!cache_path(&dir, "err-key").exists());
        fs::remove_dir_all(&dir).unwrap();
    }
}
