import { useCallback, useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { cycleMediaRepeat, setMediaVolume, toggleMediaShuffle, type MediaState } from "./api";
import { playModeSteps, type PlayMode } from "./playMode";
import { isSameTrack, keptAnchor } from "./positionAnchor";
import { hasTimeline } from "./trackClock";
import { createTrailingThrottle, subscribeVolumeSync } from "./volumeThrottle";
import { normalizeVolume } from "./volumeWheel";

export type VolumeIntent = { volume: number; expiresAt: number };

function mergeCommandState(current: MediaState, reading: MediaState, preserveTarget: boolean): MediaState {
  if (preserveTarget && current.activeSessionId && reading.activeSessionId !== current.activeSessionId) {
    return { ...current, volume: reading.volume };
  }
  const anchor = isSameTrack(current, reading) ? keptAnchor(current) : {};
  return {
    ...reading,
    ...anchor,
    hasTimeline: hasTimeline(reading),
    audioActive: current.audioActive,
    audioPeak: current.audioPeak,
    playbackStatus: current.playbackStatus,
  };
}

/**
 * Optimistic volume (with 60ms trailing throttle) and play mode handlers for `useMediaState`. Rolls back the optimistically updated field and sets `commandError` on failure.
 */
export function useMediaControls(
  mediaStateRef: MutableRefObject<MediaState>,
  mediaTargetRef: MutableRefObject<string | null>,
  volumeIntent: MutableRefObject<VolumeIntent | null>,
  setMediaState: Dispatch<SetStateAction<MediaState>>,
  setMediaCommandError: Dispatch<SetStateAction<string | null>>,
) {
  const volumeGeneration = useRef(0);
  const volumeRollback = useRef<number | null>(null);

  const sendVolume = useCallback((level: number) => {
    const gen = volumeGeneration.current;
    void setMediaVolume(level).then((next) => {
      if (gen !== volumeGeneration.current) return;
      volumeRollback.current = null;
      volumeIntent.current = null;
      setMediaState((current) => mergeCommandState(current, next, true));
    }).catch((error) => {
      console.error("Failed to set system volume", error);
      setMediaCommandError(String(error));
      if (gen !== volumeGeneration.current) return;
      const previous = volumeRollback.current;
      volumeRollback.current = null;
      volumeIntent.current = null;
      if (previous !== null) setMediaState((current) => ({ ...current, volume: previous }));
    });
  }, [setMediaCommandError, setMediaState, volumeIntent]);

  const volumeThrottle = useRef(createTrailingThrottle(sendVolume));
  useEffect(() => {
    const throttle = volumeThrottle.current;
    const unsubscribe = subscribeVolumeSync((level) => {
      volumeIntent.current = { volume: level, expiresAt: Date.now() + 600 };
      setMediaState((current) => (current.volume === level ? current : { ...current, volume: level }));
    });
    return () => {
      unsubscribe();
      throttle.cancel();
    };
  }, [setMediaState, volumeIntent]);

  const setVolume = useCallback((rawLevel: number) => {
    const level = normalizeVolume(rawLevel);
    if (volumeRollback.current === null) volumeRollback.current = mediaStateRef.current.volume;
    volumeGeneration.current += 1;
    volumeIntent.current = { volume: level, expiresAt: Date.now() + 600 };
    setMediaCommandError(null);
    setMediaState((current) => (current.volume === level ? current : { ...current, volume: level }));
    volumeThrottle.current.call(level);
  }, [mediaStateRef, setMediaCommandError, setMediaState, volumeIntent]);

  // Shown at once; the player is then stepped there with its own shuffle toggle and repeat
  // cycle, one command after another so each reads the state the previous one left.
  const setPlayMode = useCallback(async (mode: PlayMode) => {
    const before = mediaStateRef.current;
    const { toggleShuffle, repeatSteps, target } = playModeSteps(before, mode);
    setMediaCommandError(null);
    setMediaState((current) => ({ ...current, ...target }));
    try {
      const commands = [...(toggleShuffle ? [toggleMediaShuffle] : []), ...Array.from({ length: repeatSteps }, () => cycleMediaRepeat)];
      let next: MediaState | null = null;
      for (const command of commands) next = await command(mediaTargetRef.current ?? undefined);
      if (next) {
        const reading = next;
        setMediaState((current) => mergeCommandState(current, reading, false));
      }
    } catch (error) {
      console.error("Failed to change play mode", error);
      setMediaCommandError(String(error));
      setMediaState((current) => ({ ...current, shuffleActive: before.shuffleActive, repeatMode: before.repeatMode }));
    }
  }, [mediaStateRef, mediaTargetRef, setMediaCommandError, setMediaState]);

  return { setVolume, setPlayMode };
}
