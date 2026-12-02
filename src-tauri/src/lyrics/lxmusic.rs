//! Lyrics from the LX Music desktop player's own local open-api (落雪音乐). When that player is
//! the media source, the service on 127.0.0.1 serves the exact synced lyrics it displays, with
//! the translation it loaded — a surer answer than any search, and nothing leaves this computer.
//! /status names the playing track (so a stale query cannot pick up the wrong song), /lyric-all
//! gives the LRC with its translation, and /lyric is the plain-text fallback.

use std::time::Duration;

use serde_json::Value;

use super::found::{from_lines, lrc_lines, FoundLyrics};
use super::matching::{clean_title, fold, same_artist};
use super::scoring::Playing;
use super::word_formats::timed_text;

#[cfg(test)]
#[path = "lxmusic_http_tests.rs"]
mod http_tests;

#[cfg(test)]
#[path = "lxmusic_timing_tests.rs"]
mod timing_tests;

/// The port LX Music listens on unless the user changed it in its Open API settings.
pub(super) const DEFAULT_PORT: u16 = 23330;

/// Whether the media session belongs to LX Music, including the original and LX-N AUMIDs.
pub(crate) fn is_player(source_app_id: Option<&str>) -> bool {
    let id = source_app_id.unwrap_or_default().to_ascii_lowercase();
    id.contains("lx-music") || id.contains("lxmusic") || id.contains("lx_music")
        || id.contains("cn.toside.music.desktop")
}

/// A loopback client: short timeout, and never the updater's proxy — the player is on this
/// computer, and a proxy would intercept or refuse the local address.
fn local_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(2))
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|error| format!("Could not create the LX Music client: {error}"))
}

/// Whether /status describes the track that plays: the cleaned titles equal and an artist shared.
pub(super) fn status_matches(status: &Value, playing: &Playing<'_>) -> bool {
    let name = status["name"].as_str().unwrap_or_default();
    if name.trim().is_empty() {
        return false;
    }
    let singer = status["singer"].as_str().unwrap_or_default();
    fold(&clean_title(name)) == fold(&clean_title(playing.title)) && same_artist(singer, playing.artist)
}

/// LX's word stream owns its line breaks; mixing the plain stream can repeat a final word.
pub(super) fn lyrics_of(answer: &Value, title: &str) -> Option<FoundLyrics> {
    let mut timed = false;
    let plain = lrc_lines(answer["lyric"].as_str().unwrap_or_default());
    let word_lines: Vec<_> = answer["lxlyric"].as_str().unwrap_or_default().lines().filter_map(|raw| {
        let (ms, text) = lx_line(raw)?;
        if let Some(line) = lx_word_line(raw) { timed = true; Some(line) }
        else if text.contains('<') {
            // Keep LX's own line boundaries: the plain stream can combine several word lines.
            untimed_lx_text(text).map(|text| (ms, text)).or_else(||
                plain.iter().find(|(at, _)| at.abs_diff(ms) < 50).cloned())
        }
        else { Some((ms, text.to_string())) }
    }).collect();
    let mut lines = if timed { word_lines } else { plain };
    lines.sort_by_key(|(ms, _)| *ms);
    let translated = lrc_lines(answer["tlyric"].as_str().unwrap_or_default());
    let translations: Vec<String> = lines
        .iter()
        .map(|(ms, _)| translated.iter().find(|(at, _)| at.abs_diff(*ms) < 50).map(|(_, text)| text.clone()).unwrap_or_default())
        .collect();
    let has_translation = translations.iter().any(|line| !line.is_empty());
    from_lines(&lines, has_translation.then_some(translations.as_slice()), title)
}

/// Any Listen uses millisecond offsets relative to the line: `<offset,duration>word`.
/// Invalid lines fall back to plain LRC; checked arithmetic keeps malformed times harmless.
fn lx_line(raw: &str) -> Option<(u64, &str)> {
    const DAY_MS: u64 = 24 * 60 * 60 * 1000;
    let (time, rest) = raw.trim().strip_prefix('[')?.split_once(']')?;
    let (minutes, seconds) = time.split_once(':')?;
    let seconds = seconds.parse::<f64>().ok()?;
    if !seconds.is_finite() || !(0.0..60.0).contains(&seconds) { return None; }
    let ms = minutes.parse::<u64>().ok()?.checked_mul(60_000)?.checked_add((seconds * 1000.0).round() as u64)?;
    if ms > DAY_MS { return None; }
    Some((ms, rest.trim_start()))
}

fn lx_word_line(raw: &str) -> Option<(u64, String)> {
    const DAY_MS: u64 = 24 * 60 * 60 * 1000;
    let (ms, mut rest) = lx_line(raw)?;
    let mut words = Vec::new();
    while !rest.is_empty() {
        let (tag, text) = rest.strip_prefix('<')?.split_once('>')?;
        let mut fields = tag.split(',');
        let offset = fields.next()?.trim().parse::<u64>().ok()?;
        let duration = fields.next()?.trim().parse::<u64>().ok()?;
        // Some writers include a third flag; it does not affect word timing.
        fields.next();
        if fields.next().is_some() { return None; }
        let word_end = text.find('<').unwrap_or(text.len());
        let start = ms.checked_add(offset)?;
        if start.checked_add(duration)? > DAY_MS || word_end == 0 { return None; }
        words.push((start, duration, text[..word_end].to_string()));
        rest = &text[word_end..];
    }
    // LX rounds adjacent millisecond values independently. Trim only tiny overlaps,
    // keeping each next word's advertised start instead of rejecting the entire song.
    for i in 1..words.len() {
        let start = words[i].0;
        let previous = &mut words[i - 1];
        let end = previous.0.checked_add(previous.1)?;
        if start < end {
            if end - start > 2 || start < previous.0 { return None; }
            previous.1 = start - previous.0;
        }
    }
    if !words.iter().any(|(_, duration, text)| *duration > 0 && !text.trim().is_empty()) { return None; }
    Some((ms, timed_text(&words)?))
}

fn untimed_lx_text(mut text: &str) -> Option<String> {
    let mut plain = String::new();
    while let Some(open) = text.find('<') {
        plain.push_str(&text[..open]);
        let (tag, rest) = text[open + 1..].split_once('>')?;
        let fields: Vec<_> = tag.split(',').collect();
        if !(2..=3).contains(&fields.len()) || fields.iter().any(|field|
            field.trim().is_empty() || !field.trim().chars().all(|c| c.is_ascii_digit() || c == '-')) { return None; }
        text = rest;
    }
    plain.push_str(text);
    Some(plain)
}

/// The player's own lyrics for the playing track, scored as a sure answer. `Ok(None)` when the
/// player is on another song or has no lyrics; `Err` only when its service cannot be reached.
pub(super) async fn fetch(playing: &Playing<'_>, port: u16) -> Result<Option<(FoundLyrics, u32)>, String> {
    let client = local_client()?;
    let base = format!("http://127.0.0.1:{port}");
    let status = read_status(&client, &base).await?;
    if !status_matches(&status, playing) {
        return Ok(None);
    }
    let duration_ms = (status["duration"].as_f64().unwrap_or(0.0) * 1000.0).round() as i64;
    let mut found = match client.get(format!("{base}/lyric-all")).send().await {
        Ok(response) if response.status().is_success() => {
            if let Ok(answer) = response.json::<Value>().await {
                // LX clears plain lyrics on a track change before replacing word/translated
                // lyrics. Never accept those leftover fields until plain lyrics are ready.
                if answer["lyric"].as_str().is_none_or(|text| text.trim().is_empty()) {
                    return Ok(None);
                }
                lyrics_of(&answer, playing.title)
            } else { None }
        }
        _ => None,
    };
    if found.is_none() {
        if let Ok(response) = client.get(format!("{base}/lyric")).send().await {
            if response.status().is_success() {
                if let Ok(text) = response.text().await {
                    found = lyrics_of(&serde_json::json!({ "lyric": text }), playing.title);
                }
            }
        }
    }
    let after = read_status(&client, &base).await?;
    if !status_matches(&after, playing)
        || ["name", "singer", "albumName", "duration"].iter().any(|field| status[field] != after[field]) {
        return Ok(None);
    }
    Ok(found.map(|lyrics| (lyrics.with_duration(duration_ms), 100)))
}

async fn read_status(client: &reqwest::Client, base: &str) -> Result<Value, String> {
    client
        .get(format!("{base}/status"))
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|error| format!("Could not reach LX Music: {error}"))?
        .json()
        .await
        .map_err(|error| format!("LX Music sent something unexpected: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn playing<'a>(title: &'a str, artist: &'a str) -> Playing<'a> {
        Playing { title, artist, album: "", duration_ms: 0 }
    }

    #[test]
    fn the_player_is_recognized_by_its_aumid() {
        assert!(is_player(Some("lx-music-desktop.exe")));
        assert!(is_player(Some("LXMusic")));
        assert!(is_player(Some("lx_music")));
        assert!(is_player(Some("cn.toside.music.desktop")));
        assert!(is_player(Some("CN.TOSIDE.MUSIC.DESKTOP")));
        assert!(is_player(Some("cn.toside.music.desktop.netease")));
        assert!(is_player(Some("CN.TOSIDE.MUSIC.DESKTOP.NETEASE")));
        assert!(!is_player(Some("cloudmusic.exe")));
        assert!(!is_player(Some("MSEdge")));
        assert!(!is_player(None));
    }

    #[test]
    fn status_must_name_the_playing_track() {
        let status = json!({ "name": "drowsiness", "singer": "ヲタみん", "duration": 258.3 });
        assert!(status_matches(&status, &playing("drowsiness", "ヲタみん")));
        assert!(status_matches(&status, &playing("drowsiness", "")));
        assert!(!status_matches(&status, &playing("another song", "ヲタみん")));
        assert!(!status_matches(&status, &playing("drowsiness", "someone else")));
        assert!(!status_matches(&json!({ "name": "" }), &playing("drowsiness", "")));
        // Version notes do not make it another song.
        assert!(status_matches(&json!({ "name": "晴天 (Live)", "singer": "周杰伦" }), &playing("晴天", "周杰伦")));
    }

    #[test]
    fn lyrics_come_with_the_translation_matched_by_time() {
        let answer = json!({
            "lyric": "[00:00.000]作词: Bank of Innovation, Inc.\n[00:14.458]透明なTurret\n[00:17.037]絡まった　蒙昧のHeart\n",
            "tlyric": "[00:14.460]透明的炮塔\n",
        });
        let found = lyrics_of(&answer, "drowsiness").unwrap();
        assert_eq!(found.lrc, "[00:14.45]透明なTurret\n[00:17.03]絡まった　蒙昧のHeart\n");
        assert_eq!(found.translation.as_deref(), Some("[00:14.45]透明的炮塔\n"));
        assert!(lyrics_of(&json!({ "lyric": "" }), "x").is_none());
        assert!(lyrics_of(&json!({ "lyric": "[00:00.00]作词: x\n" }), "x").is_none());
    }

    #[test]
    fn word_times_keep_silences_translation_and_plain_lines() {
        let answer = json!({
            "lyric": "[00:01.00]逐字\n[00:03.00]普通歌词",
            "lxlyric": "[00:01.00]<0,300>逐<600,200,0>字\n[00:03.00]普通歌词",
            "tlyric": "[00:01.01]Word timing",
        });
        let found = lyrics_of(&answer, "Song").unwrap();
        assert_eq!(found.lrc, "[00:01.00]<00:01.00>逐<00:01.30><00:01.60>字<00:01.80>\n[00:03.00]普通歌词\n");
        assert_eq!(found.translation.as_deref(), Some("[00:01.00]Word timing\n"));
        let only_words = lyrics_of(&json!({ "lxlyric": "[00:02.00]<0,100>词" }), "Song").unwrap();
        assert_eq!(only_words.lrc, "[00:02.00]<00:02.00>词<00:02.10>\n");
    }

    #[test]
    fn missing_or_invalid_word_times_fall_back_to_plain_lyrics() {
        for text in ["", "[00:01.00]普通歌词", "[00:01.00]<-1,100>字", "[00:01.00]<0,0>字",
            "[00:01.00]<0,300>逐<100,100>字", "[00:01.00]<0,18446744073709551615>字",
            "[18446744073709551615:00.00]<0,100>字", "[00:NaN]<0,100>字",
            "[00:01.00]<0,100,0,0>字", "[00:01.00]<0,100>"] {
            let answer = json!({ "lyric": "[00:01.00]普通歌词", "lxlyric": text });
            assert_eq!(lyrics_of(&answer, "Song").unwrap().lrc, "[00:01.00]普通歌词\n", "{text}");
        }
    }

    #[test]
    fn different_plain_line_breaks_do_not_repeat_the_final_word() {
        let found = lyrics_of(&json!({
            "lyric": "[00:01.00]call you\n[00:03.00]mine",
            "lxlyric": "[00:01.00]<0,500>call <500,500>you <1000,2000>mine",
        }), "Song").unwrap();
        assert_eq!(found.lrc.matches("mine").count(), 1);
        assert_eq!(found.lrc.lines().count(), 1);
    }
}
