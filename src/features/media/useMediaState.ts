import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getMediaState, listenMediaSessionChanged, seekMedia, sendMediaCommand, type MediaCommand, type MediaPlaybackStatus, type MediaState } from "./api";
import { isIslandMoving } from "../../lib/islandMotion";
import { AUDIO_ACTIVE_THRESHOLD, DEFAULT_MEDIA_STATE, hasPlayingMediaSession, isSameMediaState } from "./mediaState";
import { evaluateSeekIntent, isSameTrack, keptAnchor, SEEK_SETTLE_MS, steadyAnchor, type SeekIntent } from "./positionAnchor";
import { playbackPosition } from "./lyrics/lrc";
import { createSmtcLyricReader } from "./lyrics/lyricClean";
import { advanceClock, clockPosition, hasTimeline, setClockPosition, NO_CLOCK, type TrackClock } from "./trackClock";
import { useAudioLevel } from "./useAudioLevel";
import { pickMediaSource } from "./pickMediaSource";
import { useMediaControls, type PlayModeIntent, type VolumeIntent } from "./useMediaControls";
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
  const seekIntent = useRef<SeekIntent | null>(null);
  const isRunningMediaCommand = useRef(false);
  // Read by the poll: paused music is read less often, since nothing on screen moves.
  const isMusicPlayingRef = useRef(false);
  const trackClock = useRef<TrackClock>(NO_CLOCK);
  const lyricReader = useRef(createSmtcLyricReader());
  const mediaPlaybackIntent = useRef<{
    status: MediaPlaybackStatus;
    expiresAt: number;
  } | null>(null);
  const mediaStateRef = useRef(mediaState);
  mediaStateRef.current = mediaState;
  const volumeIntent = useRef<VolumeIntent | null>(null);
  const playModeIntent = useRef<PlayModeIntent | null>(null);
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
      const nextMediaState = lyricReader.current(read.activeSessionId && archivedIdsRef.current.has(read.activeSessionId)
        ? { ...DEFAULT_MEDIA_STATE, sessions: read.sessions, updatedAt: read.updatedAt }
        : read);

      const now = Date.now();
      const intent = mediaPlaybackIntent.current;
      const intentActive = Boolean(intent && now < intent.expiresAt);
      const playbackStatus =
        intent && intentActive
          ? intent.status
          : nextMediaState.playbackStatus;

      if (intent && now >= intent.expiresAt) {
        mediaPlaybackIntent.current = null;
      }

      // A player that reports no position (NetEase Cloud Music) is timed by the island.
      const untimed = nextMediaState.title && !hasTimeline(nextMediaState)
        ? `${nextMediaState.sourceApp ?? ""}\u001f${nextMediaState.smtcLyricTrackTitle ?? nextMediaState.title}\u001f${nextMediaState.artist ?? ""}`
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

        const pendingMode = playModeIntent.current;
        let shuffleActive = nextMediaState.shuffleActive;
        let repeatMode = nextMediaState.repeatMode;
        if (pendingMode) {
          const sameSession = nextMediaState.activeSessionId === pendingMode.target;
          const settled = (pendingMode.shuffle === undefined || nextMediaState.shuffleActive === pendingMode.shuffle)
            && (pendingMode.repeat === undefined || nextMediaState.repeatMode === pendingMode.repeat);
          if (!sameSession || now >= pendingMode.expiresAt || settled) {
            playModeIntent.current = null;
          } else {
            if (pendingMode.shuffle !== undefined) shuffleActive = pendingMode.shuffle;
            if (pendingMode.repeat !== undefined) repeatMode = pendingMode.repeat;
          }
        }

        const reading: MediaState = {
          ...nextMediaState,
          ...timeline,
          hasTimeline: hasTimeline(nextMediaState),
          audioActive,
          audioPeak,
          playbackStatus,
          volume,
          shuffleActive,
          repeatMode,
        };
        // Until the player catches up with a seek or a play / pause from here, its readings are behind.
        const seekCheck = evaluateSeekIntent(currentState, reading, seekIntent.current, now);
        if (seekCheck.clear) seekIntent.current = null;
        const behind = intentActive || isSeeking.current || generation !== seekGeneration.current || seekCheck.keep;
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
      if (enabledRef.current) setMediaState(lyricReader.current(DEFAULT_MEDIA_STATE));
    } finally {
      isRefreshingMediaState.current = false;
      if (refreshAgain.current) {
        refreshAgain.current = false;
        if (enabledRef.current) void refreshMediaState();
      }
    }
  }, []);

  /** Moves playback to `positionMs`, shown at once; the player's reading follows. */
  const seekTo = useCallback(async (positionMs: number) => {
    const startedAt = Date.now();
    isSeeking.current = true;
    seekGeneration.current += 1;
    const generation = seekGeneration.current;
    seekIntent.current = { positionMs, setAt: startedAt, expiresAt: startedAt + SEEK_SETTLE_MS };
    setMediaState((currentState) => ({ ...currentState, positionMs, updatedAt: startedAt }));
    setMediaCommandError(null);
    try {
      const read = await seekMedia(positionMs, mediaTargetRef.current ?? undefined);
      if (generation !== seekGeneration.current) return;
      const nextMediaState = lyricReader.current(read);
      const now = Date.now();
      setMediaState((currentState) => {
        const incoming: MediaState = {
          ...nextMediaState,
          audioActive: currentState.audioActive,
          audioPeak: currentState.audioPeak,
          playbackStatus: currentState.playbackStatus,
        };
        const seekCheck = evaluateSeekIntent(currentState, incoming, seekIntent.current, now);
        if (seekCheck.clear) seekIntent.current = null;
        const anchor = seekCheck.keep && isSameTrack(currentState, incoming)
          ? keptAnchor(currentState)
          : steadyAnchor(currentState, incoming);
        return { ...incoming, ...anchor };
      });
    } catch (error) {
      console.error("Failed to seek", error);
      if (generation === seekGeneration.current) {
        seekIntent.current = null;
        setMediaCommandError(String(error));
        void refreshMediaState();
      }
    } finally {
      if (generation === seekGeneration.current) {
        isSeeking.current = false;
      }
    }
  }, [refreshMediaState]);

  const calibrate = useCallback((positionMs: number) => {
    const now = Date.now();
    const clock = setClockPosition(trackClock.current, positionMs, now);
    trackClock.current = clock;
    if (clock.key !== null) setMediaState((current) => hasTimeline(current) ? current : {
      ...current, positionMs: clockPosition(clock, now), updatedAt: now,
    });
  }, []);

  const { setVolume, setPlayMode, stateWithCapabilities } = useMediaControls(
    mediaState,
    mediaStateRef,
    volumeIntent,
    playModeIntent,
    setMediaState,
    setMediaCommandError,
    refreshMediaState,
  );

  const runMediaCommand = useCallback(
    async (command: MediaCommand) => {
      if (isRunningMediaCommand.current) {
        return;
      }

      const target = mediaTargetRef.current ?? undefined;
      const isPlayPause = command === "media_play_pause";
      const isTrackChange =
        command === "media_next" || command === "media_previous";
      const isTransport = isPlayPause || isTrackChange;

      const intendedStatus: MediaPlaybackStatus = isPlayPause
        ? mediaState.playbackStatus === "playing"
          ? "paused"
          : "playing"
        : mediaState.playbackStatus;

      if (isTransport) {
        mediaPlaybackIntent.current = {
          status: intendedStatus,
          expiresAt: Date.now() + (isPlayPause ? 1200 : 1800),
        };

        if (isPlayPause) {
          setMediaState((currentState) => ({
            ...currentState,
            available: intendedStatus === "playing" || currentState.available,
            audioActive:
              intendedStatus === "playing" && currentState.audioActive,
            audioPeak:
              intendedStatus === "paused" ? 0 : currentState.audioPeak,
            playbackStatus: intendedStatus,
            // Paused where playback is now, not where the last reading had it.
            positionMs: playbackPosition(currentState, Date.now()),
            updatedAt: Date.now(),
          }));
        }
      }

      isRunningMediaCommand.current = true;
      setIsMediaTrackChanging(isTrackChange);
      setMediaCommandError(null);
      try {
        const nextMediaState = lyricReader.current(await sendMediaCommand(command, target));

        if (!isTransport) {
          setMediaState((currentState) =>
            isSameMediaState(currentState, nextMediaState)
              ? currentState
              : nextMediaState,
          );
          return;
        }

        setMediaState((currentState) => {
          // A play / pause keeps the position it was shown at until the player's readings catch up.
          const anchor = isPlayPause && isSameTrack(currentState, nextMediaState) ? keptAnchor(currentState) : {};
          if (intendedStatus === "paused") {
            return {
              ...nextMediaState,
              ...anchor,
              audioActive: false,
              audioPeak: 0,
              playbackStatus: intendedStatus,
            };
          }

          return {
            ...nextMediaState,
            ...anchor,
            audioActive:
              nextMediaState.audioActive || currentState.audioActive,
            audioPeak: Math.max(
              nextMediaState.audioPeak,
              currentState.audioPeak * 0.82,
            ),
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
    },
    [mediaState.playbackStatus, refreshMediaState],
  );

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
      setMediaState(lyricReader.current(DEFAULT_MEDIA_STATE));
      return;
    }

    void refreshMediaState();

    let ticks = 0;
    const interval = window.setInterval(() => {
      ticks += 1;
      if (!isMusicPlayingRef.current && ticks % 4 !== 0) return;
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
