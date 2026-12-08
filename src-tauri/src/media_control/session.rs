//! Media session lookup, playback commands, metadata and album art.

use base64::Engine;
use std::{
    cell::RefCell,
    sync::{Mutex, OnceLock},
    thread,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use windows::{
    core::Interface,
    Foundation::TimeSpan,
    Media::{
        Control::{
            GlobalSystemMediaTransportControlsSession as MediaSession,
            GlobalSystemMediaTransportControlsSessionManager as MediaSessionManager,
            GlobalSystemMediaTransportControlsSessionPlaybackStatus as PlaybackStatus,
        },
        MediaPlaybackAutoRepeatMode as RepeatMode,
    },
    Storage::Streams::{DataReader, IInputStream, IRandomAccessStreamReference},
    Win32::UI::Input::KeyboardAndMouse::VIRTUAL_KEY,
};

use super::audio::{read_master_volume, read_system_audio_peak, AUDIO_ACTIVE_THRESHOLD};
use super::service::*;
use super::timeline::{self, TimelineSample, TimelineTrack};
use crate::win32;

/// Covers are shrunk before they reach the page (`cover.rs`), so a large original is read once
/// rather than refused and asked for again.
pub(super) const MAX_THUMBNAIL_BYTES: u64 = 32_000_000;
/// 100ns ticks between the Windows epoch (1601-01-01) and the Unix epoch.
pub(super) const WINDOWS_EPOCH_OFFSET_TICKS: i64 = 116_444_736_000_000_000;

/// Cache key (source app, title and artist), the data URL decoded for it, and when it was
/// first and last read.
pub(super) struct CachedThumbnail {
    pub(super) key: String,
    pub(super) value: Option<String>,
    pub(super) first_read_ms: i64,
    pub(super) last_read_ms: i64,
    /// Reads in a row that found no cover for this track.
    pub(super) misses: u32,
}

/// After a track change, how long the cover keeps being re-read: some players (NetEase with
/// InfLink-rs) publish the new title first and the new cover a moment later.
const THUMBNAIL_SETTLE_MS: i64 = 5_000;
/// How often a cover is read again while it settles.
const THUMBNAIL_SETTLE_RETRY_MS: i64 = 2_000;
/// The longest wait before a missing cover is asked for again.
const THUMBNAIL_MAX_RETRY_MS: i64 = 30_000;

/// The wait before a missing cover is read again: 1 s, then twice as long each time, up to 30 s.
/// Asking every second for as long as the track played had the player copy its cover over and
/// over (issue #93).
fn missing_cover_retry_ms(misses: u32) -> i64 {
    (500_i64 << misses.min(6)).min(THUMBNAIL_MAX_RETRY_MS)
}

/// Whether the cached cover can be used as is. A missing cover used to be cached for the whole
/// track, so a cover that arrived after the title never showed; it is retried, less and less often.
pub(super) fn thumbnail_is_fresh(entry: &CachedThumbnail, key: &str, now_ms: i64) -> bool {
    if entry.key != key { return false; }
    let since = now_ms - entry.last_read_ms;
    match entry.value {
        None => since < missing_cover_retry_ms(entry.misses),
        Some(_) => since < THUMBNAIL_SETTLE_RETRY_MS || now_ms - entry.first_read_ms >= THUMBNAIL_SETTLE_MS,
    }
}

/// Caches the last decoded album-art data URL so the 1.5s state poll does not
/// re-read and re-encode the same artwork on every tick. Keyed by the current
/// source app, title and artist, which is stable while a track is playing.
pub(super) static THUMBNAIL_CACHE: OnceLock<Mutex<Option<CachedThumbnail>>> = OnceLock::new();

pub(super) fn on_media_thread<T, F>(operation: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    super::worker::run(operation)
}

pub(super) fn request_manager() -> Result<MediaSessionManager, String> {
    let operation = MediaSessionManager::RequestAsync().map_err(|error| {
        media_error("Failed to request the Windows media session manager", error)
    })?;
    pollster::block_on(operation)
        .map_err(|error| media_error("Failed to open the Windows media session manager", error))
}

thread_local! {
    static POLL_MANAGER: RefCell<Option<MediaSessionManager>> = const { RefCell::new(None) };
}

fn poll_manager() -> Result<MediaSessionManager, String> {
    POLL_MANAGER.with(|cached| {
        if let Some(manager) = cached.borrow().as_ref() {
            return Ok(manager.clone());
        }
        let manager = request_manager()?;
        cached.replace(Some(manager.clone()));
        Ok(manager)
    })
}

pub(super) fn release_poll_manager() {
    POLL_MANAGER.with(|cached| cached.replace(None));
}

pub(super) fn resolve_session(
    manager: &MediaSessionManager,
    target: Option<&str>,
) -> Result<Option<MediaSession>, String> {
    if let Some(id) = target.filter(|id| !id.is_empty()) {
        if let Some(session) = session_by_id(manager, id)? {
            return Ok(Some(session));
        }
    }
    target_session(manager)
}

pub(super) fn session_by_id(
    manager: &MediaSessionManager,
    id: &str,
) -> Result<Option<MediaSession>, String> {
    let sessions = manager
        .GetSessions()
        .map_err(|error| media_error("Failed to enumerate Windows media sessions", error))?;

    for index in 0..sessions
        .Size()
        .map_err(|error| media_error("Failed to count Windows media sessions", error))?
    {
        let session = sessions
            .GetAt(index)
            .map_err(|error| media_error("Failed to read a Windows media session", error))?;
        if session_id(&session).as_deref() == Some(id) {
            return Ok(Some(session));
        }
    }

    Ok(None)
}

pub(super) fn target_session(
    manager: &MediaSessionManager,
) -> Result<Option<MediaSession>, String> {
    let current_session = manager.GetCurrentSession().ok();

    if current_session.as_ref().is_some_and(is_playing) {
        return Ok(current_session);
    }

    let sessions = manager
        .GetSessions()
        .map_err(|error| media_error("Failed to enumerate Windows media sessions", error))?;
    let mut first_session = None;

    for index in 0..sessions
        .Size()
        .map_err(|error| media_error("Failed to count Windows media sessions", error))?
    {
        let session = sessions
            .GetAt(index)
            .map_err(|error| media_error("Failed to read a Windows media session", error))?;

        if first_session.is_none() {
            first_session = Some(session.clone());
        }

        if is_playing(&session) {
            return Ok(Some(session));
        }
    }

    Ok(current_session.or(first_session))
}

pub(super) fn list_sessions(manager: &MediaSessionManager) -> Vec<MediaSessionInfo> {
    let mut entries = Vec::new();
    let Ok(sessions) = manager.GetSessions() else {
        return entries;
    };
    let Ok(size) = sessions.Size() else {
        return entries;
    };

    for index in 0..size {
        let Ok(session) = sessions.GetAt(index) else {
            continue;
        };
        let Some(id) = session_id(&session) else {
            continue;
        };
        if entries
            .iter()
            .any(|entry: &MediaSessionInfo| entry.id == id)
        {
            continue;
        }
        entries.push(MediaSessionInfo {
            label: friendly_app_label(&id),
            id,
            playing: is_playing(&session),
        });
    }

    entries
}

pub(super) fn session_id(session: &MediaSession) -> Option<String> {
    session
        .SourceAppUserModelId()
        .ok()
        .map(|value| value.to_string())
        .filter(|value| !value.is_empty())
}

pub(super) fn is_playing(session: &MediaSession) -> bool {
    session
        .GetPlaybackInfo()
        .and_then(|info| info.PlaybackStatus())
        .is_ok_and(|status| status == PlaybackStatus::Playing)
}

pub(super) fn run_play_pause(session: &MediaSession) -> Result<bool, String> {
    let status = session
        .GetPlaybackInfo()
        .and_then(|info| info.PlaybackStatus())
        .map_err(|error| media_error("Failed to read the active media playback state", error))?;

    if status == PlaybackStatus::Playing {
        let operation = session
            .TryPauseAsync()
            .map_err(|error| media_error("Failed to request media pause", error))?;
        pollster::block_on(operation).map_err(|error| media_error("Failed to pause media", error))
    } else {
        let operation = session
            .TryPlayAsync()
            .map_err(|error| media_error("Failed to request media playback", error))?;
        pollster::block_on(operation).map_err(|error| media_error("Failed to play media", error))
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PlayModeRejections {
    shuffle_rejected: bool,
    repeat_rejected: bool,
}

pub(super) fn set_play_mode(
    target: String,
    shuffle: Option<bool>,
    repeat: Option<RepeatMode>,
) -> Result<PlayModeRejections, String> {
    on_media_thread(move || {
        let manager = poll_manager()?;
        let session = session_by_id(&manager, &target)
            .inspect_err(|_| release_poll_manager())?
            .ok_or_else(|| "The selected media source is no longer available.".to_string())?;
        let controls = session.GetPlaybackInfo().and_then(|info| info.Controls())
            .map_err(|error| media_error("Failed to read media controls", error))?;
        let mut rejected = PlayModeRejections { shuffle_rejected: false, repeat_rejected: false };
        if let Some(shuffle) = shuffle {
            rejected.shuffle_rejected = !controls.IsShuffleEnabled().unwrap_or(false)
                || !pollster::block_on(session.TryChangeShuffleActiveAsync(shuffle)
                    .map_err(|error| media_error("Failed to request shuffle", error))?)
                    .map_err(|error| media_error("Failed to change shuffle", error))?;
            if repeat.is_some() && !rejected.shuffle_rejected {
                // Give players with mutually-exclusive play modes a moment to apply shuffle=false
                // before sending the follow-up repeat mode, avoiding dropped back-to-back IPCs.
                thread::sleep(Duration::from_millis(50));
            }
        }
        if let Some(repeat) = repeat {
            rejected.repeat_rejected = !controls.IsRepeatEnabled().unwrap_or(false)
                || !pollster::block_on(session.TryChangeAutoRepeatModeAsync(repeat)
                    .map_err(|error| media_error("Failed to request repeat mode", error))?)
                    .map_err(|error| media_error("Failed to change repeat mode", error))?;
        }
        Ok(rejected)
    })
}

pub(super) fn run_session_command(
    session: &MediaSession,
    command: MediaCommand,
) -> Result<bool, String> {
    match command {
        MediaCommand::PlayPause => run_play_pause(session),
        MediaCommand::Next => pollster::block_on(
            session
                .TrySkipNextAsync()
                .map_err(|error| media_error("Failed to request the next track", error))?,
        )
        .map_err(|error| media_error("Failed to change to the next track", error)),
        MediaCommand::Previous => pollster::block_on(
            session
                .TrySkipPreviousAsync()
                .map_err(|error| media_error("Failed to request the previous track", error))?,
        )
        .map_err(|error| media_error("Failed to change to the previous track", error)),
    }
}

pub(super) fn send_media_key(key: VIRTUAL_KEY) {
    win32::input::send_key_down(key);
    thread::sleep(Duration::from_millis(80));
    win32::input::send_key_up(key);
}

pub(super) fn read_media_state(target: Option<&str>) -> Result<MediaState, String> {
    match poll_manager() {
        Ok(manager) => read_media_state_from_manager(&manager, target)
            .inspect_err(|_| release_poll_manager()),
        Err(_) => read_media_state_without_session(),
    }
}

pub(super) fn read_media_state_from_manager(
    manager: &MediaSessionManager,
    target: Option<&str>,
) -> Result<MediaState, String> {
    let volume = read_master_volume().unwrap_or(-1.0);
    let sessions = list_sessions(manager);

    let Some(session) = resolve_session(manager, target)? else {
        // Without a session the output level is the only sign of sound, so it is read here.
        let audio_peak = read_system_audio_peak().unwrap_or(0.0);
        let audio_active = audio_peak > AUDIO_ACTIVE_THRESHOLD;
        return Ok(MediaState {
            available: false,
            audio_active,
            audio_peak,
            playback_status: if audio_active {
                "playing"
            } else {
                "unavailable"
            },
            volume,
            sessions,
            ..MediaState::empty()
        });
    };

    let source_app = session_id(&session);
    let playback_info = session
        .GetPlaybackInfo()
        .map_err(|error| media_error("Failed to read Windows media playback information", error))?;
    let playback_status = playback_info
        .PlaybackStatus()
        .map_err(|error| media_error("Failed to read Windows media playback status", error))?;
    let is_playing = playback_status == PlaybackStatus::Playing;

    let controls = playback_info.Controls().ok();
    let can_next = controls
        .as_ref()
        .and_then(|controls| controls.IsNextEnabled().ok())
        .unwrap_or(false);
    let can_previous = controls
        .as_ref()
        .and_then(|controls| controls.IsPreviousEnabled().ok())
        .unwrap_or(false);
    let can_seek = controls
        .as_ref()
        .and_then(|controls| controls.IsPlaybackPositionEnabled().ok())
        .unwrap_or(false);
    let can_shuffle = controls
        .as_ref()
        .and_then(|controls| controls.IsShuffleEnabled().ok())
        .unwrap_or(false);
    let can_repeat = controls
        .as_ref()
        .and_then(|controls| controls.IsRepeatEnabled().ok())
        .unwrap_or(false);

    let shuffle_active = playback_info
        .IsShuffleActive()
        .ok()
        .and_then(|value| value.Value().ok());
    let repeat_mode = playback_info
        .AutoRepeatMode()
        .ok()
        .and_then(|value| value.Value().ok())
        .map(repeat_mode_label)
        .unwrap_or("unknown");

    let playback_rate = playback_info
        .PlaybackRate()
        .ok()
        .and_then(|value| value.Value().ok())
        .unwrap_or(1.0);

    let Metadata { title, artist, album, thumbnail, track_id } = read_metadata(&session, source_app.as_deref());
    let now_ms = current_unix_millis();
    let track = TimelineTrack { title: title.clone(), artist: artist.clone(), track_id: track_id.clone() };
    let (position_ms, duration_ms, has_timeline) = read_timeline(&session, &track, is_playing, playback_rate, now_ms);

    Ok(MediaState {
        available: true,
        // With a session the level comes from get_audio_level, which the island polls while music
        // plays, so this state read does not sample the meter a second time.
        audio_active: false,
        audio_peak: 0.0,
        playback_status: if is_playing { "playing" } else { "paused" },
        title,
        artist,
        album,
        thumbnail,
        track_id,
        position_ms,
        duration_ms,
        has_timeline,
        can_seek,
        can_next,
        can_previous,
        shuffle_active,
        can_shuffle,
        repeat_mode,
        can_repeat,
        volume,
        source_app,
        active_session_id: session_id(&session),
        sessions,
        // The time the position is for, not when the metadata read finished.
        updated_at: now_ms,
    })
}

pub(super) fn read_media_state_without_session() -> Result<MediaState, String> {
    let audio_peak = read_system_audio_peak().unwrap_or(0.0);
    let audio_active = audio_peak > AUDIO_ACTIVE_THRESHOLD;

    Ok(MediaState {
        available: false,
        audio_active,
        audio_peak,
        playback_status: if audio_active {
            "playing"
        } else {
            "unavailable"
        },
        volume: read_master_volume().unwrap_or(-1.0),
        ..MediaState::empty()
    })
}

impl MediaState {
    pub(super) fn empty() -> Self {
        MediaState {
            available: false,
            audio_active: false,
            audio_peak: 0.0,
            playback_status: "unavailable",
            title: None,
            artist: None,
            album: None,
            thumbnail: None,
            track_id: None,
            position_ms: 0,
            duration_ms: 0,
            has_timeline: false,
            can_seek: false,
            can_next: false,
            can_previous: false,
            shuffle_active: None,
            can_shuffle: false,
            repeat_mode: "unknown",
            can_repeat: false,
            volume: -1.0,
            source_app: None,
            active_session_id: None,
            sessions: Vec::new(),
            updated_at: current_unix_millis(),
        }
    }
}

/// The elapsed time, length, and whether the session has a usable timeline for `track` at `now_ms`.
pub(super) fn read_timeline(
    session: &MediaSession,
    track: &TimelineTrack,
    is_playing: bool,
    playback_rate: f64,
    now_ms: i64,
) -> (i64, i64, bool) {
    let Some(sample) = timeline_sample(session) else { return (0, 0, false); };
    if !sample.has_timeline(now_ms) { return (0, 0, false); }
    let key = session_id(session).unwrap_or_default();
    match timeline::observe(&key, track, sample, is_playing, playback_rate, now_ms) {
        Some((position_ms, duration_ms)) => (position_ms, duration_ms, true),
        None => (0, 0, false),
    }
}

pub(super) fn timeline_sample(session: &MediaSession) -> Option<TimelineSample> {
    let timeline = session.GetTimelineProperties().ok()?;
    Some(TimelineSample {
        start_ms: timeline.StartTime().map(ticks_to_ms).unwrap_or(0),
        end_ms: timeline.EndTime().map(ticks_to_ms).unwrap_or(0),
        position_ms: timeline.Position().map(ticks_to_ms).unwrap_or(0),
        updated_ms: timeline.LastUpdatedTime().ok()
            .map(|time| (time.UniversalTime - WINDOWS_EPOCH_OFFSET_TICKS) / 10_000),
    })
}

/// What the media session says about the playing track.
#[derive(Default)]
pub(super) struct Metadata {
    pub(super) title: Option<String>,
    pub(super) artist: Option<String>,
    pub(super) album: Option<String>,
    pub(super) thumbnail: Option<String>,
    /// A song id a player plugin put among the genres (`player_track_id`).
    pub(super) track_id: Option<String>,
}

/// The song id a player plugin puts among the genres: `NCM-<id>` from NetEase Cloud Music's
/// InfLink plugin, `QQ-<id>` from QQ Music's; players without one leave genres to genres.
pub(super) fn player_track_id(genres: impl IntoIterator<Item = String>) -> Option<String> {
    genres.into_iter().map(|genre| genre.trim().to_string()).find(|genre| {
        genre
            .strip_prefix("NCM-")
            .or_else(|| genre.strip_prefix("QQ-"))
            .is_some_and(|id| !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric()))
    })
}

pub(super) fn read_metadata(session: &MediaSession, source_app: Option<&str>) -> Metadata {
    let Ok(operation) = session.TryGetMediaPropertiesAsync() else {
        return Metadata::default();
    };
    let Ok(properties) = pollster::block_on(operation) else {
        return Metadata::default();
    };

    let title = non_empty(properties.Title().ok().map(|value| value.to_string()));
    let artist = non_empty(properties.Artist().ok().map(|value| value.to_string()));
    let album = non_empty(properties.AlbumTitle().ok().map(|value| value.to_string()));
    let (artist, album) = resolve_artist_album(source_app, artist, album);
    let thumbnail = cached_thumbnail(source_app, title.as_deref(), artist.as_deref(), || {
        properties.Thumbnail().ok()
    });

    let track_id = properties
        .Genres()
        .ok()
        .and_then(|genres| player_track_id(genres.into_iter().map(|genre| genre.to_string())));

    Metadata { title, artist, album, thumbnail, track_id }
}

/// Apple Music reports the album inside the artist field, so the artist has to be split back
/// before the track can be matched against the lyrics sources. Other players keep their
/// metadata exactly as reported.
fn resolve_artist_album(
    source_app: Option<&str>,
    artist: Option<String>,
    album: Option<String>,
) -> (Option<String>, Option<String>) {
    if !is_apple_music(source_app) {
        return (artist, album);
    }
    let Some(artist) = artist else { return (None, album) };
    let (singer, split_album) = split_apple_music_artist(&artist);
    (Some(singer), album.or(split_album))
}

/// Whether the media session belongs to Apple Music for Windows, which reports the album
/// inside the artist field.
fn is_apple_music(source_app: Option<&str>) -> bool {
    let Some(id) = source_app else { return false };
    let lowered = id.to_ascii_lowercase();
    ["applemusic", "apple.music", "music.ui"].iter().any(|needle| lowered.contains(needle))
}

/// Apple Music for Windows puts the album into the artist field: "薛之谦 — 渡 The Crossing".
/// Split it back, so the track matches other players' and can be looked up.
fn split_apple_music_artist(artist: &str) -> (String, Option<String>) {
    // Only an em/en dash surrounded by spaces separates the two; an ASCII hyphen is common
    // inside artist names ("AC - DC") and must not be used.
    for dash in ['\u{2014}', '\u{2013}'] {
        let mut offset = 0;
        while let Some(found) = artist[offset..].find(dash) {
            let start = offset + found;
            let end = start + dash.len_utf8();
            let spaced_before = artist[..start].chars().next_back().is_some_and(char::is_whitespace);
            let spaced_after = artist[end..].chars().next().is_none_or(char::is_whitespace);
            offset = end;
            if !spaced_before || !spaced_after {
                continue;
            }
            let (singer, rest) = (artist[..start].trim(), artist[end..].trim());
            if singer.is_empty() {
                return (artist.to_string(), None);
            }
            if rest.is_empty() {
                return (singer.to_string(), None);
            }
            return (singer.to_string(), Some(rest.to_string()));
        }
    }
    (artist.to_string(), None)
}

pub(super) fn cached_thumbnail(
    source_app: Option<&str>,
    title: Option<&str>,
    artist: Option<&str>,
    read_reference: impl FnOnce() -> Option<IRandomAccessStreamReference>,
) -> Option<String> {
    let key = format!(
        "{}|{}|{}",
        source_app.unwrap_or_default(),
        title.unwrap_or_default(),
        artist.unwrap_or_default()
    );
    let cache = THUMBNAIL_CACHE.get_or_init(|| Mutex::new(None));
    let now = current_unix_millis();
    let mut previous = None;

    if let Ok(guard) = cache.lock() {
        if let Some(entry) = guard.as_ref() {
            if thumbnail_is_fresh(entry, &key, now) {
                return entry.value.clone();
            }
            if entry.key == key { previous = Some((entry.value.clone(), entry.first_read_ms, entry.misses)); }
        }
    }

    let read = read_reference().and_then(|reference| read_thumbnail(&reference));
    let found = read.is_some();
    // A re-read that finds nothing keeps the cover already shown for this track.
    let (value, first_read_ms, misses) = match previous {
        Some((old, first, misses)) => (read.or(old), first, misses),
        None => (read, now, 0),
    };
    let misses = if found { 0 } else { misses.saturating_add(1) };

    if let Ok(mut guard) = cache.lock() {
        *guard = Some(CachedThumbnail { key, value: value.clone(), first_read_ms, last_read_ms: now, misses });
    }

    value
}

pub(super) fn read_thumbnail(reference: &IRandomAccessStreamReference) -> Option<String> {
    let stream = pollster::block_on(reference.OpenReadAsync().ok()?).ok()?;
    let size = stream.Size().ok()?;
    if size == 0 || size > MAX_THUMBNAIL_BYTES {
        return None;
    }

    let input: IInputStream = stream.cast().ok()?;
    let reader = DataReader::CreateDataReader(&input).ok()?;
    let loaded = pollster::block_on(reader.LoadAsync(size as u32).ok()?).ok()?;
    let mut buffer = vec![0u8; loaded as usize];
    reader.ReadBytes(&mut buffer).ok()?;
    if buffer.is_empty() {
        return None;
    }
    let buffer = super::cover::shrink(buffer);

    // Detect the image type from the bytes rather than the stream's reported
    // content type: some apps (e.g. NetEase Cloud Music) report a comma-joined
    // list like "image/jpeg,image/jpe,image/jpg", which breaks the data URL.
    let mime = detect_image_mime(&buffer);
    let encoded = base64::engine::general_purpose::STANDARD.encode(&buffer);
    Some(format!("data:{mime};base64,{encoded}"))
}

pub(super) fn detect_image_mime(bytes: &[u8]) -> &'static str {
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        "image/jpeg"
    } else if bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47]) {
        "image/png"
    } else if bytes.starts_with(b"GIF8") {
        "image/gif"
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        "image/webp"
    } else if bytes.starts_with(&[0x42, 0x4D]) {
        "image/bmp"
    } else {
        "image/jpeg"
    }
}

pub(super) fn repeat_mode_label(mode: RepeatMode) -> &'static str {
    match mode {
        RepeatMode::None => "none",
        RepeatMode::Track => "track",
        RepeatMode::List => "list",
        _ => "unknown",
    }
}

/// Turns a raw AppUserModelId (e.g. `Spotify.exe`, `chrome.exe`, a packaged app
/// family name) into a short, human-friendly source label for the island.
pub(super) fn friendly_app_label(id: &str) -> String {
    let lowered = id.to_ascii_lowercase();
    let known = [
        ("cn.toside.music.desktop", "LX Music"),
        ("lx-music", "LX Music"),
        ("lxmusic", "LX Music"),
        ("lx_music", "LX Music"),
        ("spotify", "Spotify"),
        ("chrome", "Chrome"),
        ("msedge", "Edge"),
        ("edge", "Edge"),
        ("firefox", "Firefox"),
        ("brave", "Brave"),
        ("opera", "Opera"),
        ("vlc", "VLC"),
        ("itunes", "iTunes"),
        ("apple.music", "Apple Music"),
        ("applemusic", "Apple Music"),
        ("music.ui", "Apple Music"),
        ("tidal", "TIDAL"),
        ("deezer", "Deezer"),
        ("foobar", "foobar2000"),
        ("aimp", "AIMP"),
        ("netease", "NetEase Music"),
        ("cloudmusic", "NetEase Music"),
        ("qqmusic", "QQ Music"),
        ("kugou", "KuGou"),
        ("sodamusic", "Soda Music"),
        ("汽水", "Soda Music"),
        ("kuwo", "Kuwo"),
        ("potplayer", "PotPlayer"),
        ("winamp", "Winamp"),
        ("zune", "Groove"),
        ("groove", "Groove"),
    ];

    for (needle, label) in known {
        if lowered.contains(needle) {
            return label.to_string();
        }
    }

    if let Some(stripped) = lowered.strip_suffix(".exe") {
        if let Some(name) = stripped.rsplit(['\\', '/']).next() {
            if !name.is_empty() {
                let mut chars = name.chars();
                if let Some(first) = chars.next() {
                    return first.to_uppercase().collect::<String>() + chars.as_str();
                }
            }
        }
    }

    id.to_string()
}

pub(super) fn non_empty(value: Option<String>) -> Option<String> {
    value
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

pub(super) fn ticks_to_ms(span: TimeSpan) -> i64 {
    span.Duration / 10_000
}

pub(super) fn media_error(context: &str, error: windows::core::Error) -> String {
    format!("{context}: {error}")
}

pub(super) fn current_unix_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as i64)
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::{
        player_track_id, resolve_artist_album, split_apple_music_artist, thumbnail_is_fresh,
        CachedThumbnail,
    };

    #[test]
    fn lx_players_are_named_before_the_generic_netease_rule() {
        assert_eq!(super::friendly_app_label("cn.toside.music.desktop"), "LX Music");
        assert_eq!(super::friendly_app_label("CN.TOSIDE.MUSIC.DESKTOP.NETEASE"), "LX Music");
        assert_eq!(super::friendly_app_label("lx-music-desktop.exe"), "LX Music");
        assert_eq!(super::friendly_app_label("LXMusic"), "LX Music");
        assert_eq!(super::friendly_app_label("lx_music"), "LX Music");
        assert_eq!(super::friendly_app_label("cloudmusic.exe"), "NetEase Music");
    }

    #[test]
    fn a_missing_or_new_cover_is_read_again() {
        let entry = |value: Option<&str>, first: i64, last: i64, misses: u32| CachedThumbnail {
            key: "app|song|artist".into(), value: value.map(str::to_string), first_read_ms: first, last_read_ms: last, misses,
        };
        assert!(!thumbnail_is_fresh(&entry(Some("x"), 0, 0, 0), "app|other|artist", 100), "another track reads its own cover");
        assert!(thumbnail_is_fresh(&entry(None, 0, 0, 1), "app|song|artist", 999), "at most one read a second");
        assert!(!thumbnail_is_fresh(&entry(None, 0, 0, 1), "app|song|artist", 1_000), "a missing cover is retried");
        assert!(thumbnail_is_fresh(&entry(None, 0, 0, 4), "app|song|artist", 7_000), "less often each time it is still missing");
        assert!(thumbnail_is_fresh(&entry(None, 0, 0, 20), "app|song|artist", 29_000), "but at least every 30 s");
        assert!(!thumbnail_is_fresh(&entry(None, 0, 0, 20), "app|song|artist", 30_000), "but at least every 30 s");
        assert!(thumbnail_is_fresh(&entry(Some("x"), 0, 2_000, 0), "app|song|artist", 3_000), "a settling cover is read every 2 s");
        assert!(!thumbnail_is_fresh(&entry(Some("x"), 0, 2_000, 0), "app|song|artist", 4_000), "a new track's cover settles for a few seconds");
        assert!(thumbnail_is_fresh(&entry(Some("x"), 0, 5_000, 0), "app|song|artist", 60_000), "a settled cover is reused");
    }

    #[test]
    fn a_player_plugin_names_the_song_among_the_genres() {
        let genres = |list: &[&str]| list.iter().map(|genre| genre.to_string()).collect::<Vec<_>>();
        assert_eq!(player_track_id(genres(&["流行", "NCM-487885426"])).as_deref(), Some("NCM-487885426"));
        assert_eq!(player_track_id(genres(&["QQ-002Abc"])).as_deref(), Some("QQ-002Abc"));
        assert_eq!(player_track_id(genres(&["Pop", "NCM-", "NCM-12 34"])), None);
        assert_eq!(player_track_id(Vec::new()), None);
    }

    #[test]
    fn apple_music_artist_is_split_into_singer_and_album() {
        let split = |artist: &str| split_apple_music_artist(artist);
        assert_eq!(split("薛之谦 — 渡 The Crossing"), ("薛之谦".to_string(), Some("渡 The Crossing".to_string())));
        // An ASCII hyphen belongs to the artist name and must not split.
        assert_eq!(split("AC - DC — 退唱片"), ("AC - DC".to_string(), Some("退唱片".to_string())));
        assert_eq!(split("歌手 – 渡 The Crossing"), ("歌手".to_string(), Some("渡 The Crossing".to_string())));
        assert_eq!(split("歌手"), ("歌手".to_string(), None));
        assert_eq!(split("歌手 — "), ("歌手".to_string(), None));
        // Only the first separator splits.
        assert_eq!(split("歌手 — 专辑 — 副标题"), ("歌手".to_string(), Some("专辑 — 副标题".to_string())));
        // Nothing before the separator is no artist, so the field is left alone.
        assert_eq!(split(" — 专辑"), (" — 专辑".to_string(), None));
    }

    #[test]
    fn only_apple_music_gets_its_artist_split() {
        let apple = Some("AppleMusic.exe");
        assert_eq!(
            resolve_artist_album(apple, Some("薛之谦 — 渡 The Crossing".to_string()), None),
            (Some("薛之谦".to_string()), Some("渡 The Crossing".to_string()))
        );
        // A reported album wins over the one split out of the artist.
        assert_eq!(
            resolve_artist_album(apple, Some("薛之谦 — 渡 The Crossing".to_string()), Some("单曲".to_string())),
            (Some("薛之谦".to_string()), Some("单曲".to_string()))
        );
        // Other players keep their artist as it is.
        assert_eq!(
            resolve_artist_album(Some("QQMusic.exe"), Some("薛之谦 — 渡 The Crossing".to_string()), None),
            (Some("薛之谦 — 渡 The Crossing".to_string()), None)
        );
    }
}
