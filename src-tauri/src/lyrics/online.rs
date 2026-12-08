//! Asking the online sources for a track. All of them are asked at once and the answers compared:
//! each source scores its own best result against the playing track (scoring.rs), the highest
//! score wins, a tie goes to the source the track most likely lives on, and with word-by-word
//! display on a word-timed answer beats a line-timed one. The wait ends early at a sure answer
//! from the preferred source, and never lasts past `DEADLINE`.

use std::{
    future::Future,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex, OnceLock, PoisonError,
    },
    time::Duration,
};

use tokio::{
    sync::{mpsc, watch},
    time::Instant,
};

use super::found::FoundLyrics;
use super::scoring::Playing;
use super::{kugou, lrclib, netease, qqmusic, Answer, LyricsQuery};

/// How long the sources are given in all.
const DEADLINE: Duration = Duration::from_secs(10);
/// An answer scoring this much is taken without waiting for the others.
const SURE: u32 = 95;
/// Lyrics may begin and end this far past the track's length before they are taken as another recording's.
const LYRICS_OVERRUN_MS: u64 = 15_000;

/// The online sources to ask, most likely first. A song named in Chinese asks Kugou and NetEase
/// first, as LRCLIB has few Chinese songs; a song id the player gave puts its service first.
pub(super) fn source_order(query: &LyricsQuery) -> Vec<&'static str> {
    let mut sources = fallback_source_order(query);
    let player = query.source_app_id.as_deref().unwrap_or_default().to_ascii_lowercase();
    if query.apple_music && ["applemusic", "apple.music", "music.ui"].iter().any(|sign| player.contains(sign))
        && super::applemusic::read_token().is_some() { sources.insert(0, "applemusic"); }
    sources
}
fn fallback_source_order(query: &LyricsQuery) -> Vec<&'static str> {
    if !query.chinese {
        return vec!["lrclib"];
    }
    let player = query.source_app_id.as_deref().unwrap_or_default().to_ascii_lowercase();
    if qqmusic::track_id(query.track_id.as_deref()).is_some() || player.contains("qqmusic") {
        return vec!["qqmusic", "kugou", "netease", "lrclib"];
    }
    let chinese_named = format!("{}{}", query.title, query.artist).chars().any(|c| ('\u{4E00}'..='\u{9FFF}').contains(&c));
    match (netease::track_id(query.track_id.as_deref()).is_some(), chinese_named) {
        (true, _) => vec!["netease", "kugou", "qqmusic", "lrclib"],
        (false, true) => vec!["kugou", "netease", "qqmusic", "lrclib"],
        (false, false) => vec!["lrclib", "kugou", "netease", "qqmusic"],
    }
}

/// The start of the last timed line of LRC text, in ms.
fn last_line_ms(lrc: &str) -> Option<u64> {
    lrc.lines()
        .filter_map(|line| {
            let stamp = line.strip_prefix('[')?.split(']').next()?;
            let (minutes, seconds) = stamp.split_once(':')?;
            let seconds: f64 = seconds.parse().ok()?;
            Some(minutes.parse::<u64>().ok()? * 60_000 + (seconds * 1000.0) as u64)
        })
        .max()
}

/// Whether lyrics can belong to a track of this length: a lyric that runs on well past the end
/// is another, longer recording's (a live version, an extended mix).
fn fits_length(found: &FoundLyrics, duration_ms: i64) -> bool {
    duration_ms <= 0 || last_line_ms(&found.lrc).is_none_or(|last| last <= duration_ms as u64 + LYRICS_OVERRUN_MS)
}

/// One source's answer to compare.
struct Offer {
    index: usize,
    source: &'static str,
    found: FoundLyrics,
    score: u32,
}

impl Offer {
    fn has_words(&self) -> bool {
        self.found.lrc.contains('<')
    }

    /// Higher is better: word times when asked for, then the score; an earlier source breaks ties.
    fn rank(&self, word_fill: bool) -> (bool, u32, std::cmp::Reverse<usize>) {
        (word_fill && self.has_words(), self.score, std::cmp::Reverse(self.index))
    }

    fn is_sure(&self, word_fill: bool) -> bool {
        self.score >= SURE && (!word_fill || self.has_words())
    }
}

/// What one source said.
type Reply = (usize, &'static str, Result<Option<(FoundLyrics, u32)>, String>);

async fn ask(source: &'static str, query: &LyricsQuery) -> Result<Option<(FoundLyrics, u32)>, String> {
    let playing = Playing { title: &query.title, artist: &query.artist, album: &query.album, duration_ms: query.duration_ms };
    let id = query.track_id.as_deref();
    match source {
        "kugou" => kugou::fetch(&playing).await,
        "netease" => netease::fetch(&playing, id).await,
        "qqmusic" => qqmusic::fetch(&playing, id).await,
        "applemusic" => match super::applemusic::read_token() {
            Some(token) => super::applemusic::fetch(&query.title, &query.artist, &query.album, query.duration_ms, &token)
                .await.map(|found| found.map(|found| (found, 100))),
            None => Ok(None),
        },
        _ => lrclib::fetch(&playing).await,
    }
}

struct ActiveGroup {
    signature: String,
    requests: Vec<(u64, watch::Sender<bool>)>,
}

/// Cancels an in-flight online lookup when a lookup for a different track starts. Concurrent
/// lookups with the same signature share the slot without cancelling each other.
struct CancelSlot {
    next_id: AtomicU64,
    active: Mutex<Option<ActiveGroup>>,
}

impl CancelSlot {
    fn new() -> Self {
        Self { next_id: AtomicU64::new(1), active: Mutex::new(None) }
    }

    fn register(&self, signature: String) -> (CancelGuard<'_>, watch::Receiver<bool>) {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = watch::channel(false);
        let mut stale = None;
        {
            let mut guard = self.active.lock().unwrap_or_else(PoisonError::into_inner);
            match guard.as_mut() {
                Some(group) if group.signature == signature => {
                    group.requests.push((id, tx));
                }
                _ => {
                    stale = guard.replace(ActiveGroup { signature, requests: vec![(id, tx)] });
                }
            }
        }
        if let Some(group) = stale {
            for (_, sender) in group.requests {
                let _ = sender.send(true);
            }
        }
        (CancelGuard { slot: self, id }, rx)
    }

    fn unregister(&self, id: u64) {
        let mut guard = self.active.lock().unwrap_or_else(PoisonError::into_inner);
        let clear = if let Some(group) = guard.as_mut() {
            group.requests.retain(|(entry_id, _)| *entry_id != id);
            group.requests.is_empty()
        } else {
            false
        };
        if clear {
            *guard = None;
        }
    }
}

struct CancelGuard<'a> {
    slot: &'a CancelSlot,
    id: u64,
}

impl Drop for CancelGuard<'_> {
    fn drop(&mut self) {
        self.slot.unregister(self.id);
    }
}

struct AbortOnDrop(Vec<tauri::async_runtime::JoinHandle<()>>);

impl Drop for AbortOnDrop {
    fn drop(&mut self) {
        for task in &self.0 {
            task.abort();
        }
    }
}

static ACTIVE_FETCH: OnceLock<CancelSlot> = OnceLock::new();

fn active_fetch_slot() -> &'static CancelSlot {
    ACTIVE_FETCH.get_or_init(CancelSlot::new)
}

fn query_signature(query: &LyricsQuery) -> String {
    format!(
        "{}\u{1f}{}\u{1f}{}\u{1f}{}\u{1f}{}\u{1f}{}\u{1f}{}\u{1f}{}\u{1f}{}",
        query.title,
        query.artist,
        query.album,
        query.duration_ms,
        query.chinese,
        query.apple_music,
        query.word_fill,
        query.source_app_id.as_deref().unwrap_or_default(),
        query.track_id.as_deref().unwrap_or_default(),
    )
}

fn is_exact_track_id_source(source: &str, track_id: Option<&str>) -> bool {
    (source == "qqmusic" && qqmusic::track_id(track_id).is_some())
        || (source == "netease" && netease::track_id(track_id).is_some())
}

async fn fetch_with<F, Fut>(
    query: &LyricsQuery,
    sources: &[&'static str],
    deadline_duration: Duration,
    slot: &CancelSlot,
    ask_source: F,
) -> Result<Option<Answer>, String>
where
    F: Fn(&'static str, LyricsQuery) -> Fut + Send + Sync + 'static,
    Fut: Future<Output = Result<Option<(FoundLyrics, u32)>, String>> + Send + 'static,
{
    let (_guard, mut cancel_rx) = slot.register(query_signature(query));
    if *cancel_rx.borrow() {
        return Err("Lyrics lookup cancelled".to_string());
    }
    let deadline = Instant::now() + deadline_duration;
    let (sender, mut receiver) = mpsc::unbounded_channel::<Reply>();
    let ask_source = Arc::new(ask_source);
    let mut tasks = Vec::with_capacity(sources.len());
    for (index, source) in sources.iter().copied().enumerate() {
        let (sender, query, ask_source) = (sender.clone(), query.clone(), Arc::clone(&ask_source));
        tasks.push(tauri::async_runtime::spawn(async move {
            let _ = sender.send((index, source, ask_source(source, query).await));
        }));
    }
    let _abort_tasks = AbortOnDrop(tasks);
    drop(sender);
    let (mut best, mut pending, mut errors, mut cancelled) = (None::<Offer>, vec![true; sources.len()], Vec::new(), false);
    let mut summary = Vec::new();
    while pending.iter().any(|&waiting| waiting) {
        if *cancel_rx.borrow() {
            cancelled = true;
            break;
        }
        let received = tokio::select! {
            biased;
            _ = cancel_rx.changed() => {
                if *cancel_rx.borrow() {
                    cancelled = true;
                    break;
                }
                continue;
            }
            message = tokio::time::timeout_at(deadline, receiver.recv()) => message,
        };
        let Ok(Some((index, source, result))) = received else { break };
        pending[index] = false;
        match result {
            Ok(Some((found, score))) if fits_length(&found, query.duration_ms) => {
                summary.push(format!("{source} {score}"));
                let offer = Offer { index, source, found, score };
                if best.as_ref().is_none_or(|current| offer.rank(query.word_fill) > current.rank(query.word_fill)) {
                    best = Some(offer);
                }
            }
            Ok(Some((_, score))) if score == 100 && is_exact_track_id_source(source, query.track_id.as_deref()) => {
                // An exact track-id match rejected by duration points to stale/mismatched SMTC
                // duration metadata; never turn it into an authoritative negative cache entry.
                summary.push(format!("{source} length-mismatch"));
                errors.push(format!("{source} exact track match outlasted track duration"));
            }
            Ok(_) => {
                summary.push(format!("{source} -"));
            }
            Err(error) => {
                summary.push(format!("{source} error"));
                errors.push(error);
            }
        }
        // A sure answer ends the wait once every source that outranks it has replied.
        if best.as_ref().is_some_and(|offer| offer.is_sure(query.word_fill) && pending[..offer.index].iter().all(|&waiting| !waiting)) {
            break;
        }
    }
    drop(_abort_tasks);
    eprintln!(
        "[lyrics] {} - {}: {} -> {}",
        query.title,
        query.artist,
        summary.join(", "),
        if cancelled { "cancelled" } else { best.as_ref().map_or("none", |offer| offer.source) }
    );
    if cancelled {
        return Err("Lyrics lookup cancelled".to_string());
    }
    match best {
        Some(offer) => Ok(Some((offer.source, offer.found))),
        None if errors.is_empty() && pending.iter().all(|&waiting| !waiting) => Ok(None),
        None => Err(if errors.is_empty() { "No lyrics source answered in time".to_string() } else { errors.join("; ") }),
    }
}

/// The best answer of the online sources. Returns `Ok(None)` only when every asked source
/// finished without errors and none had a matching lyric.
pub(super) async fn fetch(query: &LyricsQuery) -> Result<Option<Answer>, String> {
    let sources = source_order(query);
    fetch_with(query, &sources, DEADLINE, active_fetch_slot(), |source, query| async move {
        ask(source, &query).await
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn query(title: &str, chinese: bool, track_id: Option<&str>) -> LyricsQuery {
        LyricsQuery {
            title: title.into(),
            artist: String::new(),
            album: String::new(),
            duration_ms: 0,
            folder: String::new(),
            online: true,
            chinese,
            track_id: track_id.map(Into::into),
            source_app_id: None,
            lx_enabled: false,
            lx_port: None,
            lx_fallback: false,
            word_fill: false,
            apple_music: false,
        }
    }

    fn offer(index: usize, score: u32, lrc: &str) -> Offer {
        Offer { index, source: "x", found: FoundLyrics { lrc: lrc.into(), translation: None, duration_ms: None }, score }
    }

    #[test]
    fn chinese_songs_ask_the_chinese_sources_first() {
        assert_eq!(source_order(&query("余香", false, None)), ["lrclib"]);
        assert_eq!(source_order(&query("余香", true, None)), ["kugou", "netease", "qqmusic", "lrclib"]);
        assert_eq!(source_order(&query("Yesterday", true, None)), ["lrclib", "kugou", "netease", "qqmusic"]);
        assert_eq!(source_order(&query("Yesterday", true, Some("NCM-1"))), ["netease", "kugou", "qqmusic", "lrclib"]);
        assert_eq!(source_order(&query("Yesterday", true, Some("QQ-123")))[0], "qqmusic");
    }

    #[test]
    fn the_higher_score_wins_and_an_earlier_source_breaks_ties() {
        assert!(offer(2, 96, "[00:01.00]a").rank(false) > offer(0, 90, "[00:01.00]a").rank(false));
        assert!(offer(0, 90, "[00:01.00]a").rank(false) > offer(2, 90, "[00:01.00]a").rank(false));
    }

    #[test]
    fn word_timed_lyrics_win_when_word_by_word_is_on() {
        let words = offer(3, 85, "[00:01.00]<00:01.00>a<00:01.50>");
        let lines = offer(0, 99, "[00:01.00]a");
        assert!(words.rank(true) > lines.rank(true));
        assert!(lines.rank(false) > words.rank(false));
        assert!(lines.is_sure(false));
        assert!(!lines.is_sure(true));
        assert!(!offer(0, 94, "[00:01.00]a").is_sure(false));
    }

    #[test]
    fn lyrics_far_longer_than_the_track_are_another_recording() {
        let found = |lrc: &str| FoundLyrics { lrc: lrc.into(), translation: None, duration_ms: None };
        let lrc = "[00:01.00]a\n[03:50.00]b\n";
        assert_eq!(last_line_ms(lrc), Some(230_000));
        assert!(fits_length(&found(lrc), 240_000));
        assert!(fits_length(&found(lrc), 0));
        assert!(!fits_length(&found(lrc), 200_000));
        assert!(fits_length(&found("no timestamps"), 100_000));
    }

    #[test]
    fn partial_errors_timeouts_and_exact_id_length_mismatch_never_return_authoritative_none() {
        let q = query("余香", true, None);
        let sources = ["qqmusic", "kugou", "netease", "lrclib"];
        // 1 Ok(None) (LRCLIB) + 3 Err -> Err, never Ok(None).
        let partial_err = tauri::async_runtime::block_on(fetch_with(&q, &sources, Duration::from_secs(1), &CancelSlot::new(), |src, _| async move {
            if src == "lrclib" { Ok(None) } else { Err(format!("{src} failed")) }
        }));
        assert!(partial_err.is_err());
        // 1 Ok(None) + remaining timed out -> Err, never Ok(None).
        let partial_timeout = tauri::async_runtime::block_on(fetch_with(&q, &sources, Duration::from_millis(40), &CancelSlot::new(), |src, _| async move {
            if src == "lrclib" { Ok(None) } else { tokio::time::sleep(Duration::from_secs(5)).await; Ok(None) }
        }));
        assert!(partial_timeout.is_err());
        // All 4 sources finished with Ok(None) and zero errors -> authoritative Ok(None).
        let all_none = tauri::async_runtime::block_on(fetch_with(&q, &sources, Duration::from_secs(1), &CancelSlot::new(), |_, _| async move { Ok(None) }));
        assert_eq!(all_none, Ok(None));
        // Exact track_id hit (score 100) rejected by fits_length -> Err (suspect duration), not Ok(None).
        let mut qq_q = query("晴天", true, Some("QQ-123"));
        qq_q.duration_ms = 120_000;
        let mismatch = tauri::async_runtime::block_on(fetch_with(&qq_q, &sources, Duration::from_secs(1), &CancelSlot::new(), |src, _| async move {
            if src == "qqmusic" {
                Ok(Some((FoundLyrics { lrc: "[03:50.00]long song".into(), translation: None, duration_ms: None }, 100)))
            } else {
                Ok(None)
            }
        }));
        assert!(mismatch.is_err());
    }

    #[test]
    fn newer_distinct_query_cancels_in_flight_lookup() {
        tauri::async_runtime::block_on(async {
            let slot = Arc::new(CancelSlot::new());
            let q1 = query("Song A", true, Some("QQ-1"));
            let q2 = query("Song B", true, Some("QQ-2"));
            let slot1 = Arc::clone(&slot);
            let first = tauri::async_runtime::spawn(async move {
                fetch_with(&q1, &["qqmusic"], Duration::from_secs(5), &slot1, |_, _| async move {
                    tokio::time::sleep(Duration::from_secs(5)).await;
                    Ok(None)
                })
                .await
            });
            tokio::time::sleep(Duration::from_millis(20)).await;
            let second = fetch_with(&q2, &["qqmusic"], Duration::from_secs(1), &slot, |_, _| async move {
                Ok(Some((FoundLyrics { lrc: "[00:01.00]B".into(), translation: None, duration_ms: None }, 100)))
            })
            .await;
            assert!(matches!(second, Ok(Some(("qqmusic", _)))));
            let first_result = tokio::time::timeout(Duration::from_millis(500), first).await.unwrap().unwrap();
            assert!(first_result.is_err());
        });
    }

    #[test]
    #[ignore = "Requires the anonymous online sources; run by hand to check the recognition rate"]
    fn live_variants_of_the_same_songs_are_found() {
        // (title, artist, duration ms): tracks as players write them, with notes and extra singers.
        let tracks = [
            ("晴天", "周杰伦", 269_000),
            ("晴天 (Live)", "周杰伦", 0),
            ("Get Lucky (feat. Pharrell Williams & Nile Rodgers)", "Daft Punk", 369_000),
            ("Yesterday - Remastered 2009", "The Beatles", 125_000),
            ("七里香", "周杰倫", 299_000),
            ("Shape of You", "Ed Sheeran", 233_000),
        ];
        let mut found = 0;
        for (title, artist, duration_ms) in tracks {
            let mut q = query(title, true, None);
            (q.artist, q.duration_ms) = (artist.to_string(), duration_ms);
            let answer = tauri::async_runtime::block_on(fetch(&q));
            println!("{title} / {artist}: {:?}", answer.as_ref().map(|a| a.as_ref().map(|(source, _)| *source)));
            found += usize::from(matches!(answer, Ok(Some(_))));
        }
        assert!(found >= tracks.len() - 1, "found {found} of {}", tracks.len());
    }
}
