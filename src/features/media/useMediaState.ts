import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getMediaState, listenMediaSessionChanged, seekMedia, sendMediaCommand, type MediaCommand, type MediaPlaybackStatus, type MediaState } from "./api";
import { isIslandMoving } from "../../lib/islandMotion";
import { AUDIO_ACTIVE_THRESHOLD, DEFAULT_MEDIA_STATE, hasPlayingMediaSession, isSameMediaState } from "./mediaState";
import { isSameTrack, isSeekConfirmed, keptAnchor, steadyAnchor, withSessionPlayingIntent } from "./positionAnchor";
import { playbackPosition } from "./lyrics/lrc";
import { advanceClock, clockPosition, hasTimeline, setClockPosition, NO_CLOCK, type TrackClock } from "./trackClock";
import { useAudioLevel } from "./useAudioLevel";
import { pickMediaSource } from "./pickMediaSource";
import { useMediaControls, type VolumeIntent } from "./useMediaControls";
import { useMusicSourcePriority } from "./useMusicSourcePriority";
import { useMusicShortcutRegistration } from "./useMusicShortcuts";

/**
 * Media session state, playback commands and the source the island currently controls.
 * With `enabled` false (music switched off) nothing is polled and the state stays empty.
 * `waveformOnScreen` says whether the collapsed waveform slot can show the output level;
 * while it is not, the level is neither polled nor folded in, so it re-renders nothing.
 */
export function useMediaState(enabled: boolean, waveformOnScreen: boolean, waveformPlayingOnly: boolean) {
  const [mediaState, setMediaState] =
    useState<MediaState>(DEFAULT_MEDIA_STATE);
  useMusicShortcutRegistration(enabled, mediaState.activeSessionId ?? undefined);
  const [isMediaTrackChanging, setIsMediaTrackChanging] = useState(false);
  const [mediaCommandError, setMediaCommandError] = useState<string | null>(
    null,
  );
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const mediaTargetRef = useRef<string | null>(null);
  const isRefreshingMediaState = useRef(false);
  // A change event that came while a read was under way: read again once it is done.
  const refreshAgain = useRef(false);
  // Bumped when a seek starts and ends: a reading begun before then has the old position.
  const seekGeneration = useRef(0);
  const isSeeking = useRef(false);
  const isRunningMediaCommand = useRef(false);
  // Read by the poll: paused music is read less often, since nothing on screen moves.
  const isMusicPlayingRef = useRef(false);
  const trackClock = useRef<TrackClock>(NO_CLOCK);
  const mediaPlaybackIntent = useRef<{
    status: MediaPlaybackStatus;
    expiresAt: number;
  } | null>(null);
  // Holds an island-initiated seek until the player confirms the new position (or 1.5s elapses).
  const seekIntent = useRef<{
    positionMs: number;
    startedAt: number;
    expiresAt: number;
  } | null>(null);
  const followUpTimers = useRef<number[]>([]);
  const mediaStateRef = useRef(mediaState);
  mediaStateRef.current = mediaState;
  const volumeIntent = useRef<VolumeIntent | null>(null);
  const { musicSourcePriority, archivedMusicSources, reorderMusicSource, removeMusicSource } =
    useMusicSourcePriority(mediaState.sessions);
  const showWaveform = !waveformPlayingOnly || hasPlayingMediaSession(mediaState.sessions, archivedMusicSources);
  const showsLevel = waveformOnScreen && showWaveform;
  const showsLevelRef = useRef(showsLevel);
  useEffect(() => {
    showsLevelRef.current = showsLevel;
  }, [showsLevel]);
  // Archived players (Settings → Music) are not followed, even when Windows offers nothing else.
  const archivedIdsRef = useRef<ReadonlySet<string>>(new Set());
  const archivedKey = JSON.stringify(archivedMusicSources.map((source) => source.id));

  const clearFollowUps = useCallback(() => {
    for (const timer of followUpTimers.current) window.clearTimeout(timer);
    followUpTimers.current = [];
  }, []);

  useEffect(() => clearFollowUps, [clearFollowUps]);

  const refreshMediaState = useCallback(async () => {
    if (!enabledRef.current) return;
    if (isRefreshingMediaState.current) {
      refreshAgain.current = true;
      return;
    }

    isRefreshingMediaState.current = true;
    const generation = seekGeneration.current;

    try {
      const read = await getMediaState(
        mediaTargetRef.current ?? undefined,
      );
      if (!enabledRef.current) return;
      // With no other player in the order to pick, Windows answers with its current session; when
      // that is an archived player the island shows no music, keeping only the session list.
      const nextMediaState: MediaState = read.activeSessionId && archivedIdsRef.current.has(read.activeSessionId)
        ? { ...DEFAULT_MEDIA_STATE, sessions: read.sessions, updatedAt: read.updatedAt }
        : read;

      const now = Date.now();
      const intent = mediaPlaybackIntent.current;
      // Release the intent early as soon as the player reports the expected status.
      if (intent && (now >= intent.expiresAt || nextMediaState.playbackStatus === intent.status)) {
        mediaPlaybackIntent.current = null;
      }
      const intentActive = Boolean(mediaPlaybackIntent.current);
      const playbackStatus =
        mediaPlaybackIntent.current
          ? mediaPlaybackIntent.current.status
          : nextMediaState.playbackStatus;
      const sessions = mediaPlaybackIntent.current
        ? withSessionPlayingIntent(nextMediaState.sessions, nextMediaState.activeSessionId, playbackStatus === "playing")
        : nextMediaState.sessions;

      const pendingSeek = seekIntent.current;
      let holdSeek = false;
      if (pendingSeek) {
        if (isSeekConfirmed(nextMediaState.positionMs, pendingSeek.positionMs, pendingSeek.startedAt, now, playbackStatus === "playing")
          || now >= pendingSeek.expiresAt) {
          seekIntent.current = null;
        } else {
          holdSeek = true;
        }
      }

      // A player that reports no position (NetEase Cloud Music) is timed by the island.
      const untimed = nextMediaState.title && !hasTimeline(nextMediaState)
        ? `${nextMediaState.sourceApp ?? ""}\u001f${nextMediaState.title}\u001f${nextMediaState.artist ?? ""}`
        : null;
      trackClock.current = untimed ? advanceClock(trackClock.current, untimed, playbackStatus === "playing", now) : NO_CLOCK;
      const timeline = untimed ? { positionMs: clockPosition(trackClock.current, now), updatedAt: now } : {};

      setMediaState((currentState) => {
        const nextPeak = Math.max(
          currentState.audioPeak * 0.82,
          nextMediaState.audioPeak,
        );
        const audioActive = playbackStatus !== "paused" &&
          (nextMediaState.audioActive || nextPeak > AUDIO_ACTIVE_THRESHOLD);
        // Off screen, the peak stays as it was: a new one each poll re-rendered the open island.
        const audioPeak = !audioActive ? 0 : showsLevelRef.current ? nextPeak : currentState.audioPeak;

        const pendingVolume = volumeIntent.current;
        const volume = pendingVolume && now < pendingVolume.expiresAt ? pendingVolume.volume : nextMediaState.volume;
        if (pendingVolume && now >= pendingVolume.expiresAt) volumeIntent.current = null;

        const reading: MediaState = {
          ...nextMediaState,
          sessions,
          ...timeline,
          hasTimeline: hasTimeline(nextMediaState),
          audioActive,
          audioPeak,
          playbackStatus,
          volume,
        };
        // Until the player catches up with a seek or a play / pause from here, its readings are behind.
        const behind = intentActive || holdSeek || isSeeking.current || generation !== seekGeneration.current;
        const anchor = behind && isSameTrack(currentState, reading)
          ? keptAnchor(currentState)
          : steadyAnchor(currentState, reading);
        const merged: MediaState = { ...reading, ...anchor };

        if (isSameMediaState(currentState, merged)) {
          return currentState;
        }

        return merged;
      });
    } catch (error) {
      console.error("Failed to read media state", error);
      if (enabledRef.current) setMediaState(DEFAULT_MEDIA_STATE);
    } finally {
      isRefreshingMediaState.current = false;
      if (refreshAgain.current) {
        refreshAgain.current = false;
        if (enabledRef.current) void refreshMediaState();
      }
    }
  }, []);

  const scheduleFollowUps = useCallback(() => {
    clearFollowUps();
    followUpTimers.current = [
      window.setTimeout(() => void refreshMediaState(), 160),
      window.setTimeout(() => void refreshMediaState(), 480),
    ];
  }, [clearFollowUps, refreshMediaState]);

  /** Moves playback to `positionMs`, shown at once; the player's reading follows. */
  const seekTo = useCallback(async (positionMs: number) => {
    const startedAt = Date.now();
    isSeeking.current = true;
    seekGeneration.current += 1;
    seekIntent.current = { positionMs, startedAt, expiresAt: startedAt + 1500 };
    setMediaState((currentState) => ({ ...currentState, positionMs, updatedAt: startedAt }));
    setMediaCommandError(null);
    try {
      const nextMediaState = await seekMedia(positionMs, mediaTargetRef.current ?? undefined);
      const caughtUp = isSeekConfirmed(
        nextMediaState.positionMs, positionMs, startedAt, Date.now(), mediaStateRef.current.playbackStatus === "playing",
      );
      if (caughtUp) seekIntent.current = null;
      else scheduleFollowUps();
      setMediaState((currentState) => ({
        ...nextMediaState,
        ...(caughtUp ? {} : keptAnchor(currentState)),
        audioActive: currentState.audioActive,
        audioPeak: currentState.audioPeak,
        playbackStatus: currentState.playbackStatus,
      }));
    } catch (error) {
      console.error("Failed to seek", error);
      seekIntent.current = null;
      setMediaCommandError(String(error));
    } finally {
      isSeeking.current = false;
      seekGeneration.current += 1;
    }
  }, [scheduleFollowUps]);

  const calibrate = useCallback((positionMs: number) => {
    const now = Date.now();
    const clock = setClockPosition(trackClock.current, positionMs, now);
    trackClock.current = clock;
    if (clock.key !== null) setMediaState((current) => hasTimeline(current) ? current : {
      ...current, positionMs: clockPosition(clock, now), updatedAt: now,
    });
  }, []);

  const { setVolume, setPlayMode, stateWithCapabilities } = useMediaControls(
    mediaState, mediaStateRef, volumeIntent, setMediaState, setMediaCommandError, refreshMediaState,
  );

  const runMediaCommand = useCallback(async (command: MediaCommand) => {
    if (isRunningMediaCommand.current) return;
    const target = mediaTargetRef.current ?? undefined;
    const isPlayPause = command === "media_play_pause";
    const isTrackChange = command === "media_next" || command === "media_previous";
    const isTransport = isPlayPause || isTrackChange;
    const intendedStatus: MediaPlaybackStatus = isPlayPause
      ? (mediaState.playbackStatus === "playing" ? "paused" : "playing")
      : mediaState.playbackStatus;

    if (isTransport) {
      mediaPlaybackIntent.current = { status: intendedStatus, expiresAt: Date.now() + (isPlayPause ? 1200 : 1800) };
      if (isPlayPause) {
        const now = Date.now();
        setMediaState((currentState) => ({
          ...currentState,
          available: intendedStatus === "playing" || currentState.available,
          audioActive: intendedStatus === "playing" && currentState.audioActive,
          audioPeak: intendedStatus === "paused" ? 0 : currentState.audioPeak,
          playbackStatus: intendedStatus,
          sessions: withSessionPlayingIntent(currentState.sessions, currentState.activeSessionId, intendedStatus === "playing"),
          positionMs: playbackPosition(currentState, now),
          updatedAt: now,
        }));
      }
    }

    isRunningMediaCommand.current = true;
    setIsMediaTrackChanging(isTrackChange);
    setMediaCommandError(null);
    try {
      const nextMediaState = await sendMediaCommand(command, target);
      if (!isTransport) {
        setMediaState((currentState) => (isSameMediaState(currentState, nextMediaState) ? currentState : nextMediaState));
        return;
      }

      const confirmed = nextMediaState.playbackStatus === intendedStatus;
      if (isPlayPause && confirmed) mediaPlaybackIntent.current = null;
      else if (isPlayPause) scheduleFollowUps();

      setMediaState((currentState) => {
        const anchor = isPlayPause && !confirmed && isSameTrack(currentState, nextMediaState)
          ? keptAnchor(currentState)
          : isPlayPause && isSameTrack(currentState, nextMediaState)
            ? steadyAnchor(currentState, { ...nextMediaState, playbackStatus: intendedStatus })
            : {};
        const sessions = isPlayPause && !confirmed
          ? withSessionPlayingIntent(nextMediaState.sessions, nextMediaState.activeSessionId, intendedStatus === "playing")
          : nextMediaState.sessions;
        const paused = intendedStatus === "paused";
        return {
          ...nextMediaState,
          ...anchor,
          sessions,
          audioActive: paused ? false : nextMediaState.audioActive || currentState.audioActive,
          audioPeak: paused ? 0 : Math.max(nextMediaState.audioPeak, currentState.audioPeak * 0.82),
          playbackStatus: intendedStatus,
        };
      });
    } catch (error) {
      console.error(`Failed to run media command: ${command}`, error);
      setMediaCommandError(String(error));
      mediaPlaybackIntent.current = null;
      await refreshMediaState();
    } finally {
      isRunningMediaCommand.current = false;
      setIsMediaTrackChanging(false);
    }
  }, [mediaState.playbackStatus, refreshMediaState, scheduleFollowUps]);

  // The fast meter only runs while a media session reports playing. Without a session the 1.5s
  // state poll below reads the peak itself; letting the system's noise floor (any app making a
  // sound) keep the fast meter going is what kept it running after a pause (#75).
  useAudioLevel(
    setMediaState,
    mediaPlaybackIntent,
    enabled && showsLevel && mediaState.available && mediaState.playbackStatus === "playing",
  );

  useEffect(() => {
    if (!enabled) {
      setMediaState(DEFAULT_MEDIA_STATE);
      return;
    }

    void refreshMediaState();

    let ticks = 0;
    const interval = window.setInterval(() => {
      ticks += 1;
      if (!isMusicPlayingRef.current && ticks % 2 !== 0) return;
      if (!isIslandMoving()) void refreshMediaState();
    }, 1500);

    // A seek, pause or new track in the player is read at once rather than at the next poll.
    let stopListening: (() => void) | null = null;
    let disposed = false;
    listenMediaSessionChanged(() => void refreshMediaState())
      .then((unlisten) => (disposed ? unlisten() : (stopListening = unlisten)))
      .catch((error) => console.error("Cannot listen for media session changes", error));

    return () => {
      disposed = true;
      stopListening?.();
      window.clearInterval(interval);
    };
  }, [enabled, refreshMediaState]);

  useEffect(() => {
    isMusicPlayingRef.current = mediaState.playbackStatus === "playing" || mediaState.audioActive;
  }, [mediaState.playbackStatus, mediaState.audioActive]);

  useEffect(() => {
    archivedIdsRef.current = new Set(JSON.parse(archivedKey) as string[]);
    if (enabled) void refreshMediaState();
  }, [archivedKey, enabled, refreshMediaState]);

  const effectiveMediaTarget = useMemo(
    () => pickMediaSource(mediaState.sessions, musicSourcePriority),
    [musicSourcePriority, mediaState.sessions],
  );

  useEffect(() => {
    if (!enabled || mediaTargetRef.current === effectiveMediaTarget) {
      return;
    }
    mediaTargetRef.current = effectiveMediaTarget;
    mediaPlaybackIntent.current = null;
    void refreshMediaState();
  }, [effectiveMediaTarget, enabled, refreshMediaState]);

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
