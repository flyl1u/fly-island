import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getMediaState, listenMediaSessionChanged, seekMedia, sendMediaCommand, type MediaCommand, type MediaState } from "./api";
import { isIslandMoving } from "../../lib/islandMotion";
import { AUDIO_ACTIVE_THRESHOLD, DEFAULT_MEDIA_STATE, isSameMediaState } from "./mediaState";
import { isSameTrack, isSeekConfirmed, keptAnchor, steadyAnchor } from "./positionAnchor";
import { playbackPosition } from "./lyrics/lrc";
import { advanceClock, clockPosition, hasTimeline, setClockPosition, NO_CLOCK, type TrackClock } from "./trackClock";
import { useAudioLevel } from "./useAudioLevel";
import { pickMediaSource } from "./pickMediaSource";
import { reconcilePlayMode, useMediaControls, type PlayModeIntent, type VolumeIntent } from "./useMediaControls";
import { useMusicSourcePriority } from "./useMusicSourcePriority";
import { useMusicShortcutRegistration } from "./useMusicShortcuts";

type PlaybackIntent = { sessionId: string | null; status: "playing" | "paused"; expiresAt: number };
type SeekIntent = { track: MediaState; positionMs: number; startedAt: number; expiresAt: number };

const COMMAND_SETTLE_MS = 1_200;

function changePlayback(state: MediaState, status: "playing" | "paused", at: number): MediaState {
  return {
    ...state,
    audioActive: status === "playing" && state.audioActive,
    audioPeak: status === "playing" ? state.audioPeak : 0,
    playbackStatus: status,
    positionMs: playbackPosition(state, at),
    updatedAt: at,
  };
}

/** One ordered stream of player snapshots, with immediate local feedback for island controls. */
export function useMediaState(enabled: boolean, waveformOnScreen: boolean, waveformPlayingOnly = false) {
  const [mediaState, setMediaState] = useState<MediaState>(DEFAULT_MEDIA_STATE);
  const [isMediaTrackChanging, setIsMediaTrackChanging] = useState(false);
  const [mediaCommandError, setMediaCommandError] = useState<string | null>(null);
  useMusicShortcutRegistration(enabled, mediaState.activeSessionId ?? undefined);

  const mediaStateRef = useRef(mediaState);
  mediaStateRef.current = mediaState;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const waveformRef = useRef(waveformOnScreen);
  waveformRef.current = waveformOnScreen;

  const mediaTargetRef = useRef<string | null>(null);
  const archivedIds = useRef<ReadonlySet<string>>(new Set());
  const { musicSourcePriority, archivedMusicSources, reorderMusicSource, removeMusicSource } =
    useMusicSourcePriority(mediaState.sessions);
  const hasPlayer = mediaState.available
    && !archivedMusicSources.some((source) => source.id === mediaState.activeSessionId);
  const showWaveform = enabled && (!waveformPlayingOnly || hasPlayer);
  const archivedKey = JSON.stringify(archivedMusicSources.map((source) => source.id));

  const refreshing = useRef(false);
  const refreshAgain = useRef(false);
  const readVersion = useRef(0);
  const lastPlaybackObservedAt = useRef(0);
  const followUpTimers = useRef<number[]>([]);
  const trackClock = useRef<TrackClock>(NO_CLOCK);
  const transportCommand = useRef<symbol | null>(null);
  const playbackIntent = useRef<PlaybackIntent | null>(null);
  const seekIntent = useRef<SeekIntent | null>(null);
  const volumeIntent = useRef<VolumeIntent | null>(null);
  const playModeIntent = useRef<PlayModeIntent | null>(null);

  const invalidateReads = useCallback(() => { readVersion.current += 1; }, []);

  const refreshMediaState = useCallback(async () => {
    if (!enabledRef.current) return;
    if (refreshing.current) {
      refreshAgain.current = true;
      return;
    }

    refreshing.current = true;
    const version = readVersion.current;
    try {
      const read = await getMediaState(mediaTargetRef.current ?? undefined);
      // A request already in flight at a control or source change belongs to the old view.
      if (!enabledRef.current || version !== readVersion.current) return;
      lastPlaybackObservedAt.current = read.updatedAt;
      const snapshot = read.activeSessionId && archivedIds.current.has(read.activeSessionId)
        ? { ...DEFAULT_MEDIA_STATE, sessions: read.sessions, updatedAt: read.updatedAt }
        : read;

      const now = Date.now();
      const playback = playbackIntent.current;
      if (playback && (playback.sessionId !== snapshot.activeSessionId
        || now >= playback.expiresAt || snapshot.playbackStatus === playback.status)) {
        playbackIntent.current = null;
      }
      const playbackStatus = playbackIntent.current?.status ?? snapshot.playbackStatus;
      const playing = playbackStatus === "playing";
      const seek = seekIntent.current;
      if (seek && (!isSameTrack(seek.track, snapshot) || now >= seek.expiresAt
        || isSeekConfirmed(snapshot.positionMs, seek.positionMs, seek.startedAt, snapshot.updatedAt, playing))) {
        seekIntent.current = null;
      }
      const keepPosition = playbackIntent.current !== null || seekIntent.current !== null;

      const mode = reconcilePlayMode(snapshot, playModeIntent.current, now);
      playModeIntent.current = mode;
      const pendingVolume = volumeIntent.current;
      if (pendingVolume && now >= pendingVolume.expiresAt) volumeIntent.current = null;

      const timed = hasTimeline(snapshot);
      const untimed = snapshot.title && !timed
        ? `${snapshot.sourceApp ?? ""}\u001f${snapshot.title}\u001f${snapshot.artist ?? ""}`
        : null;
      trackClock.current = untimed ? advanceClock(trackClock.current, untimed, playing, now) : NO_CLOCK;
      const timeline = untimed ? { positionMs: clockPosition(trackClock.current, now), updatedAt: now } : {};

      setMediaState((current) => {
        const peak = Math.max(current.audioPeak * 0.82, snapshot.audioPeak);
        const audioActive = playbackStatus !== "paused" && (snapshot.audioActive || peak > AUDIO_ACTIVE_THRESHOLD);
        const reading: MediaState = {
          ...snapshot,
          ...timeline,
          hasTimeline: timed,
          audioActive,
          audioPeak: audioActive ? waveformRef.current ? peak : current.audioPeak : 0,
          playbackStatus,
          shuffleActive: mode?.change.shuffle ?? snapshot.shuffleActive,
          repeatMode: mode?.change.repeat ?? snapshot.repeatMode,
          volume: pendingVolume && now < pendingVolume.expiresAt ? pendingVolume.volume : snapshot.volume,
        };
        const anchor = keepPosition && isSameTrack(current, reading)
          ? keptAnchor(current)
          : steadyAnchor(current, reading);
        const next = { ...reading, ...anchor };
        return isSameMediaState(current, next) ? current : next;
      });
    } catch (error) {
      console.error("Failed to read media state", error);
    } finally {
      refreshing.current = false;
      if (refreshAgain.current) {
        refreshAgain.current = false;
        void refreshMediaState();
      }
    }
  }, []);

  const clearFollowUps = useCallback(() => {
    for (const timer of followUpTimers.current) window.clearTimeout(timer);
    followUpTimers.current = [];
  }, []);

  const refreshAfterCommand = useCallback(() => {
    // Command results can arrive after a newer session event. Only the snapshot reader
    // publishes state; it starts a new read here and retries for players that publish late.
    invalidateReads();
    clearFollowUps();
    if (!enabledRef.current) return;
    void refreshMediaState();
    followUpTimers.current = [65, 180, 480, COMMAND_SETTLE_MS].map((delay) =>
      window.setTimeout(() => void refreshMediaState(), delay));
  }, [clearFollowUps, invalidateReads, refreshMediaState]);

  const seekTo = useCallback(async (positionMs: number) => {
    const startedAt = Date.now();
    const track = mediaStateRef.current;
    const intent: SeekIntent = { track, positionMs, startedAt, expiresAt: Infinity };
    seekIntent.current = intent;
    invalidateReads();
    setMediaState((current) => ({ ...current, positionMs, updatedAt: startedAt }));
    setMediaCommandError(null);
    try {
      await seekMedia(positionMs, track.activeSessionId ?? undefined);
      intent.expiresAt = Date.now() + COMMAND_SETTLE_MS;
    } catch (error) {
      if (seekIntent.current === intent) {
        seekIntent.current = null;
        setMediaCommandError(String(error));
      }
    } finally {
      refreshAfterCommand();
    }
  }, [invalidateReads, refreshAfterCommand]);

  const calibrate = useCallback((positionMs: number) => {
    const now = Date.now();
    const clock = setClockPosition(trackClock.current, positionMs, now);
    trackClock.current = clock;
    if (clock.key !== null) setMediaState((current) => hasTimeline(current) ? current : {
      ...current, positionMs: clockPosition(clock, now), updatedAt: now,
    });
  }, []);

  const { setVolume, setPlayMode, stateWithCapabilities } = useMediaControls(
    mediaState, mediaStateRef, volumeIntent, playModeIntent,
    setMediaState, setMediaCommandError, invalidateReads, refreshAfterCommand,
  );

  const runMediaCommand = useCallback(async (command: MediaCommand) => {
    if (transportCommand.current) return;
    const token = Symbol();
    transportCommand.current = token;
    const current = mediaStateRef.current;
    const target = current.activeSessionId ?? mediaTargetRef.current ?? undefined;
    const isTrackChange = command !== "media_play_pause";
    const now = Date.now();
    const intent: PlaybackIntent | null = isTrackChange ? null : {
      sessionId: current.activeSessionId,
      status: current.playbackStatus === "playing" ? "paused" : "playing",
      expiresAt: Infinity,
    };
    invalidateReads();
    setIsMediaTrackChanging(isTrackChange);
    setMediaCommandError(null);
    if (intent) {
      playbackIntent.current = intent;
      if (trackClock.current.key !== null) {
        trackClock.current = advanceClock(trackClock.current, trackClock.current.key, intent.status === "playing", now);
      }
      setMediaState((state) => changePlayback(state, intent.status, now));
    }

    try {
      await sendMediaCommand(command, target);
      if (intent) intent.expiresAt = Date.now() + COMMAND_SETTLE_MS;
    } catch (error) {
      if (transportCommand.current === token) {
        if (playbackIntent.current === intent) playbackIntent.current = null;
        setMediaCommandError(String(error));
      }
    } finally {
      if (transportCommand.current === token) {
        transportCommand.current = null;
        setIsMediaTrackChanging(false);
        refreshAfterCommand();
      }
    }
  }, [invalidateReads, refreshAfterCommand]);

  useAudioLevel(setMediaState, enabled && hasPlayer && waveformOnScreen && mediaState.playbackStatus === "playing");

  useEffect(() => {
    if (!enabled) {
      playbackIntent.current = null;
      seekIntent.current = null;
      playModeIntent.current = null;
      trackClock.current = NO_CLOCK;
      transportCommand.current = null;
      setIsMediaTrackChanging(false);
      setMediaState(DEFAULT_MEDIA_STATE);
      return;
    }

    let ticks = 0;
    const interval = window.setInterval(() => {
      ticks += 1;
      const media = mediaStateRef.current;
      if (media.playbackStatus !== "playing" && !media.audioActive && ticks % 2 !== 0) return;
      if (!isIslandMoving()) void refreshMediaState();
    }, 1500);

    let stopListening: (() => void) | null = null;
    let disposed = false;
    listenMediaSessionChanged((observation) => {
      if (disposed) return;
      if (observation && !playbackIntent.current && observation.sessionId === mediaStateRef.current.activeSessionId
        && observation.observedAt > lastPlaybackObservedAt.current) {
        const status = observation.playing ? "playing" : "paused";
        if (status !== mediaStateRef.current.playbackStatus) {
          // Confirmed by Windows. The disc, wave and clocks can respond while metadata is loading.
          lastPlaybackObservedAt.current = observation.observedAt;
          invalidateReads();
          const clock = trackClock.current;
          if (clock.key !== null) {
            trackClock.current = advanceClock(clock, clock.key, observation.playing, observation.observedAt);
          }
          setMediaState((current) => current.activeSessionId === observation.sessionId
            ? changePlayback(current, status, observation.observedAt)
            : current);
        }
      }
      void refreshMediaState();
    })
      .then((unlisten) => (disposed ? unlisten() : (stopListening = unlisten)))
      .catch((error) => console.error("Cannot listen for media session changes", error));
    const onVisibility = () => {
      if (!document.hidden) void refreshMediaState();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      disposed = true;
      stopListening?.();
      invalidateReads();
      clearFollowUps();
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [clearFollowUps, enabled, invalidateReads, refreshMediaState]);

  useEffect(() => {
    archivedIds.current = new Set(JSON.parse(archivedKey) as string[]);
    invalidateReads();
    if (enabled) void refreshMediaState();
  }, [archivedKey, enabled, invalidateReads, refreshMediaState]);

  const effectiveMediaTarget = useMemo(
    () => pickMediaSource(mediaState.sessions, musicSourcePriority),
    [musicSourcePriority, mediaState.sessions],
  );

  useEffect(() => {
    if (!enabled || mediaTargetRef.current === effectiveMediaTarget) return;
    mediaTargetRef.current = effectiveMediaTarget;
    invalidateReads();
    void refreshMediaState();
  }, [effectiveMediaTarget, enabled, invalidateReads, refreshMediaState]);

  return {
    mediaState: stateWithCapabilities,
    showWaveform,
    isMediaTrackChanging,
    mediaCommandError,
    musicSourcePriority,
    runMediaCommand,
    seekTo,
    calibrate,
    setVolume,
    setPlayMode,
    reorderMusicSource,
    removeMusicSource,
  };
}
