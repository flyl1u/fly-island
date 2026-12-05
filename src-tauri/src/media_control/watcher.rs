//! Tells the island when a media session changes, so a seek, pause or new track in the player
//! shows at once instead of at the next 1.5 s poll.
//!
//! A thread holds the session manager and listens to every session's timeline, playback and media
//! property events (and to the manager's, to follow sessions coming and going). It starts with the
//! first state read and stops on its own once the island has stopped reading (music switched off),
//! so the next read starts it again. The poll stays: some players raise no events at all.

use std::{
    sync::{
        atomic::{AtomicBool, AtomicI64, Ordering},
        mpsc::{self, Receiver, RecvTimeoutError, SyncSender},
    },
    thread,
    time::{Duration, Instant},
};
use serde::Serialize;
use tauri::{AppHandle, Emitter};
use windows::{
    Foundation::TypedEventHandler,
    Media::{
        Control::{
            GlobalSystemMediaTransportControlsSession as MediaSession,
            GlobalSystemMediaTransportControlsSessionManager as MediaSessionManager,
            GlobalSystemMediaTransportControlsSessionPlaybackStatus as PlaybackStatus,
        },
        MediaPlaybackAutoRepeatMode,
    },
};

use super::{
    diagnostics::player_kind,
    session::{current_unix_millis, request_manager, session_id, timeline_sample},
    timeline::TimelineSample,
};
use crate::win32;

/// A fresh transport probe can include the status so the island can update before a full read.
const MEDIA_CHANGED_EVENT: &str = "media-session-changed";
/// Events this close together are told once (a track change raises several).
const COALESCE: Duration = Duration::from_millis(15);
/// Timeline-only changes (a player pushes its position every second or so) are told at most this
/// often so a seek in the player updates the island promptly without flooding it.
const TIMELINE_INTERVAL: Duration = Duration::from_millis(450);
/// Other changes are told at once, then at most this often while they keep coming, with one more
/// at the end so the last of them is not lost (still protecting against rapid spam, issue #93).
const CHANGED_INTERVAL: Duration = Duration::from_millis(250);
const PLAYBACK_INTERVAL: Duration = Duration::from_millis(60);
// NetEase can update the SMTC broker without delivering events to a subscribed session.
const NETEASE_PROBE_INTERVAL: Duration = Duration::from_millis(100);
/// The watcher stops once no state has been read for this long (well past the paused poll).
const IDLE_STOP_MS: i64 = 20_000;
const IDLE_CHECK: Duration = Duration::from_secs(2);

static RUNNING: AtomicBool = AtomicBool::new(false);
static LAST_READ_MS: AtomicI64 = AtomicI64::new(0);
static FOLLOW_NETEASE: AtomicBool = AtomicBool::new(false);

/// Ordered: a burst is told as the strongest signal in it.
#[derive(Clone, Copy, PartialEq, PartialOrd)]
enum Signal {
    /// The position moved on (timeline only).
    Timeline,
    /// Something about a session changed.
    Changed,
    Playback,
    /// A fresh probe has already observed a change.
    Transport,
    /// Sessions came or went: listen to the new set.
    Sessions,
}

/// Tells the island immediately that playback state changed (e.g. from a global shortcut).
pub(super) fn notify_changed(app: &AppHandle) {
    let _ = app.emit(MEDIA_CHANGED_EVENT, ());
}

pub(super) fn follow_netease(id: Option<&str>) {
    FOLLOW_NETEASE.store(id.is_some_and(is_netease), Ordering::Relaxed);
}

fn is_netease(id: &str) -> bool {
    player_kind(id) == Some("cloudmusic.exe")
}

/// Notes a state read and starts the watcher if it is not running.
pub(super) fn keep_alive(app: &AppHandle) {
    LAST_READ_MS.store(current_unix_millis(), Ordering::Relaxed);
    if RUNNING.swap(true, Ordering::AcqRel) {
        return;
    }
    let app = app.clone();
    let started = thread::Builder::new().name("media-watcher".into()).spawn(move || {
        if let Err(error) = watch(&app) {
            eprintln!("media session watcher stopped: {error}");
        }
        RUNNING.store(false, Ordering::Release);
    });
    if started.is_err() {
        RUNNING.store(false, Ordering::Release);
    }
}

fn watch(app: &AppHandle) -> Result<(), String> {
    let _apartment = win32::com::ComApartment::multithreaded()
        .map_err(|error| format!("Failed to initialize COM: {error}"))?;
    let manager = request_manager()?;
    let (sender, receiver) = mpsc::sync_channel::<Signal>(64);
    let _manager_events = ManagerEvents::subscribe(&manager, &sender);
    let mut sessions = subscribe_sessions(&manager, &sender);
    let mut throttle = Throttle::new(Instant::now());
    let mut next_probe = Instant::now();
    let mut previous = None;

    loop {
        let now = Instant::now();
        let follow_netease = FOLLOW_NETEASE.load(Ordering::Relaxed);
        let mut wait = throttle.wait(now).unwrap_or(IDLE_CHECK).min(IDLE_CHECK);
        if follow_netease {
            wait = wait.min(next_probe.saturating_duration_since(now));
        }
        match receiver.recv_timeout(wait) {
            Ok(signal) => {
                let signal = drain(&receiver, signal);
                if signal == Signal::Sessions {
                    sessions.clear();
                    sessions = subscribe_sessions(&manager, &sender);
                }
                throttle.note(signal);
            }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return Ok(()),
        }
        let mut playback = None;
        if follow_netease && Instant::now() >= next_probe {
            next_probe = Instant::now() + NETEASE_PROBE_INTERVAL;
            let observed_at = current_unix_millis();
            if let Ok(snapshot) = netease_transport() {
                if transport_changed(previous.as_ref(), snapshot.as_ref()) {
                    playback = snapshot.as_ref().map(|sample| PlaybackObservation {
                        session_id: sample.id.clone(),
                        playing: sample.status == PlaybackStatus::Playing,
                        observed_at,
                    });
                    throttle.note(Signal::Transport);
                }
                previous = snapshot;
            }
        } else if !follow_netease {
            previous = None;
        }
        if throttle.take_due(Instant::now()) {
            if let Some(playback) = playback {
                let _ = app.emit(MEDIA_CHANGED_EVENT, playback);
            } else {
                notify_changed(app);
            }
        }
        if current_unix_millis() - LAST_READ_MS.load(Ordering::Relaxed) > IDLE_STOP_MS {
            return Ok(());
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PlaybackObservation {
    session_id: String,
    playing: bool,
    observed_at: i64,
}

struct Transport {
    id: String,
    status: PlaybackStatus,
    shuffle: Option<bool>,
    repeat: Option<MediaPlaybackAutoRepeatMode>,
    timeline: Option<TimelineSample>,
}

fn netease_transport() -> windows::core::Result<Option<Transport>> {
    // Use a new manager even though the watcher retains one for event subscriptions.
    let manager = pollster::block_on(MediaSessionManager::RequestAsync()?)?;
    for session in manager.GetSessions()? {
        let Some(id) = session_id(&session).filter(|id| is_netease(id)) else { continue };
        let info = session.GetPlaybackInfo()?;
        return Ok(Some(Transport {
            id,
            status: info.PlaybackStatus()?,
            shuffle: info.IsShuffleActive().and_then(|value| value.Value()).ok(),
            repeat: info.AutoRepeatMode().and_then(|value| value.Value()).ok(),
            timeline: timeline_sample(&session),
        }));
    }
    Ok(None)
}

fn transport_changed(before: Option<&Transport>, after: Option<&Transport>) -> bool {
    let (Some(before), Some(after)) = (before, after) else {
        return before.is_some() != after.is_some();
    };
    if before.id != after.id || before.status != after.status
        || before.shuffle != after.shuffle || before.repeat != after.repeat
    {
        return true;
    }
    let (Some(old), Some(new)) = (before.timeline, after.timeline) else {
        return before.timeline.is_some() != after.timeline.is_some();
    };
    if old.start_ms != new.start_ms || old.end_ms != new.end_ms {
        return true;
    }
    if old == new {
        return false;
    }
    let delta = match (old.updated_ms, new.updated_ms) {
        (Some(old), Some(new)) if after.status == PlaybackStatus::Playing => (new - old).max(0),
        _ => 0,
    };
    // Natural clock ticks need no IPC. A seek usually changes the sample's position beyond
    // the elapsed time, or any amount when paused.
    let moved = new.position_ms - old.position_ms;
    if after.status == PlaybackStatus::Playing { (moved - delta).abs() > 300 } else { moved != 0 }
}

/// Holds signals back so the island is told at most once per interval, and never loses the last.
struct Throttle {
    last_emit: Instant,
    pending: Option<Signal>,
}

impl Throttle {
    fn new(now: Instant) -> Self {
        Self { last_emit: now.checked_sub(TIMELINE_INTERVAL).unwrap_or(now), pending: None }
    }

    fn interval(signal: Signal) -> Duration {
        match signal {
            Signal::Timeline => TIMELINE_INTERVAL,
            Signal::Changed => CHANGED_INTERVAL,
            Signal::Playback => PLAYBACK_INTERVAL,
            Signal::Transport | Signal::Sessions => Duration::ZERO,
        }
    }

    fn note(&mut self, signal: Signal) {
        self.pending = Some(self.pending.map_or(signal, |pending| if signal > pending { signal } else { pending }));
    }

    /// How long until the pending signal is due, if one is waiting.
    fn wait(&self, now: Instant) -> Option<Duration> {
        let due = self.last_emit + Self::interval(self.pending?);
        Some(due.saturating_duration_since(now))
    }

    /// Whether to tell the island now; clears the pending signal when it does.
    fn take_due(&mut self, now: Instant) -> bool {
        if self.wait(now).is_none_or(|left| !left.is_zero()) {
            return false;
        }
        self.pending = None;
        self.last_emit = now;
        true
    }
}

/// Waits out a burst of signals; the strongest of them.
fn drain(receiver: &Receiver<Signal>, first: Signal) -> Signal {
    let deadline = Instant::now() + COALESCE;
    let mut signal = first;
    while let Some(left) = deadline.checked_duration_since(Instant::now()) {
        match receiver.recv_timeout(left) {
            Ok(next) if next > signal => signal = next,
            Ok(_) => {}
            Err(_) => break,
        }
    }
    signal
}

fn subscribe_sessions(manager: &MediaSessionManager, sender: &SyncSender<Signal>) -> Vec<SessionEvents> {
    let Ok(sessions) = manager.GetSessions() else {
        return Vec::new();
    };
    sessions.into_iter().map(|session| SessionEvents::subscribe(session, sender)).collect()
}

fn notify<S, A>(sender: &SyncSender<Signal>, signal: Signal) -> TypedEventHandler<S, A>
where
    S: windows::core::RuntimeType + 'static,
    A: windows::core::RuntimeType + 'static,
{
    let sender = sender.clone();
    TypedEventHandler::new(move |_, _| {
        // Full means a burst is already on its way.
        let _ = sender.try_send(signal);
        Ok(())
    })
}

/// One session's event handlers, removed when dropped.
struct SessionEvents {
    session: MediaSession,
    timeline: Option<i64>,
    playback: Option<i64>,
    media: Option<i64>,
}

impl SessionEvents {
    fn subscribe(session: MediaSession, sender: &SyncSender<Signal>) -> Self {
        Self {
            timeline: session.TimelinePropertiesChanged(&notify(sender, Signal::Timeline)).ok(),
            playback: session.PlaybackInfoChanged(&notify(sender, Signal::Playback)).ok(),
            media: session.MediaPropertiesChanged(&notify(sender, Signal::Changed)).ok(),
            session,
        }
    }
}

impl Drop for SessionEvents {
    fn drop(&mut self) {
        if let Some(token) = self.timeline {
            let _ = self.session.RemoveTimelinePropertiesChanged(token);
        }
        if let Some(token) = self.playback {
            let _ = self.session.RemovePlaybackInfoChanged(token);
        }
        if let Some(token) = self.media {
            let _ = self.session.RemoveMediaPropertiesChanged(token);
        }
    }
}

/// The manager's session-list handlers, removed when dropped.
struct ManagerEvents<'a> {
    manager: &'a MediaSessionManager,
    sessions: Option<i64>,
    current: Option<i64>,
}

impl<'a> ManagerEvents<'a> {
    fn subscribe(manager: &'a MediaSessionManager, sender: &SyncSender<Signal>) -> Self {
        Self {
            manager,
            sessions: manager.SessionsChanged(&notify(sender, Signal::Sessions)).ok(),
            current: manager.CurrentSessionChanged(&notify(sender, Signal::Sessions)).ok(),
        }
    }
}

impl Drop for ManagerEvents<'_> {
    fn drop(&mut self) {
        if let Some(token) = self.sessions {
            let _ = self.manager.RemoveSessionsChanged(token);
        }
        if let Some(token) = self.current {
            let _ = self.manager.RemoveCurrentSessionChanged(token);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{transport_changed, PlaybackStatus, Signal, Throttle, TimelineSample, Transport, CHANGED_INTERVAL, TIMELINE_INTERVAL};
    use std::time::{Duration, Instant};

    #[test]
    fn a_stream_of_changes_is_told_once_per_interval_and_the_last_is_kept() {
        let start = Instant::now();
        let mut throttle = Throttle::new(start);
        throttle.note(Signal::Changed);
        assert!(throttle.take_due(start), "the first change is told at once");
        let mut told = 0;
        for step in 1..=41 {
            let now = start + Duration::from_millis(step * 50);
            throttle.note(Signal::Changed);
            if throttle.take_due(now) { told += 1; }
        }
        assert!(told <= 9, "two seconds of changes every 50 ms are throttled, not {told}");
        let end = start + Duration::from_millis(2_050) + CHANGED_INTERVAL;
        assert!(throttle.take_due(end), "the last change is told once the interval is over");
        assert!(!throttle.take_due(end + CHANGED_INTERVAL), "and nothing after it");
    }

    #[test]
    fn timeline_ticks_wait_longer_and_sessions_never_wait() {
        let start = Instant::now();
        let mut throttle = Throttle::new(start);
        throttle.note(Signal::Timeline);
        assert!(throttle.take_due(start));
        throttle.note(Signal::Timeline);
        assert!(!throttle.take_due(start + TIMELINE_INTERVAL / 2));
        throttle.note(Signal::Sessions);
        assert!(throttle.take_due(start + TIMELINE_INTERVAL / 2), "a new session is told at once");
    }

    #[test]
    fn the_fresh_probe_reports_controls_and_seeks_without_streaming_clock_ticks() {
        let sample = |position_ms, at| TimelineSample {
            start_ms: 0, end_ms: 200_000, position_ms, updated_ms: Some(at),
        };
        let playing = Transport {
            id: "cloudmusic.exe".into(), status: PlaybackStatus::Playing,
            shuffle: Some(false), repeat: None, timeline: Some(sample(20_000, 10_000)),
        };
        let tick = Transport { timeline: Some(sample(22_050, 12_000)), ..playing };
        let paused = Transport { id: tick.id.clone(), status: PlaybackStatus::Paused, ..tick };
        assert!(!transport_changed(Some(&Transport {
            id: tick.id.clone(), timeline: Some(sample(20_000, 10_000)), ..tick
        }), Some(&tick)));
        assert!(transport_changed(Some(&tick), Some(&paused)));
        let seek = Transport { id: tick.id.clone(), timeline: Some(sample(50_000, 12_100)), ..tick };
        assert!(transport_changed(Some(&tick), Some(&seek)));
        let mode = Transport { id: tick.id.clone(), shuffle: Some(true), ..tick };
        assert!(transport_changed(Some(&tick), Some(&mode)));
    }
}
