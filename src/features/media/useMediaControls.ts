import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { setMediaPlayMode, setMediaVolume, type MediaRepeatMode, type MediaState, type PlayModeRejections } from "./api";
import { playModeChange, type PlayMode } from "./playMode";
import { createTrailingThrottle, subscribeVolumeSync } from "./volumeThrottle";
import { normalizeVolume } from "./volumeWheel";

export type VolumeIntent = { volume: number; expiresAt: number };
export type PlayModeIntent = {
  target: string;
  shuffle?: boolean;
  repeat?: MediaRepeatMode;
  expiresAt: number;
};

const PLAY_MODE_SETTLE_MS = 1500;
const PLAY_MODE_REFRESH_DELAY_MS = 80;

/** Optimistic volume and session-scoped play mode controls for `useMediaState`. */
export function useMediaControls(
  mediaState: MediaState,
  mediaStateRef: MutableRefObject<MediaState>,
  volumeIntent: MutableRefObject<VolumeIntent | null>,
  playModeIntent: MutableRefObject<PlayModeIntent | null>,
  setMediaState: Dispatch<SetStateAction<MediaState>>,
  setMediaCommandError: Dispatch<SetStateAction<string | null>>,
  refreshMediaState: () => Promise<void>,
) {
  const volumeGeneration = useRef(0);
  const volumeRollback = useRef<number | null>(null);
  const playModeGeneration = useRef(0);
  const playModeRefreshTimer = useRef<number | undefined>(undefined);
  const [rejections, setRejections] = useState<(PlayModeRejections & { target: string }) | null>(null);
  const stateWithCapabilities = useMemo(() => {
    if (!rejections || rejections.target !== mediaState.activeSessionId) return mediaState;
    return { ...mediaState, canShuffle: mediaState.canShuffle && !rejections.shuffleRejected,
      canRepeat: mediaState.canRepeat && !rejections.repeatRejected };
  }, [mediaState, rejections]);

  const sendVolume = useCallback((level: number) => {
    const gen = volumeGeneration.current;
    void setMediaVolume(level).then((next) => {
      if (gen !== volumeGeneration.current) return;
      volumeRollback.current = null;
      volumeIntent.current = null;
      setMediaState((current) => ({ ...current, volume: next.volume }));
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
      window.clearTimeout(playModeRefreshTimer.current);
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

  const setPlayMode = useCallback(async (mode: PlayMode) => {
    const target = stateWithCapabilities.activeSessionId;
    if (!target) return;
    const change = playModeChange(stateWithCapabilities, mode);
    if (change.shuffle === undefined && change.repeat === undefined) return;
    const gen = ++playModeGeneration.current;
    window.clearTimeout(playModeRefreshTimer.current);
    playModeIntent.current = {
      target,
      shuffle: change.shuffle,
      repeat: change.repeat,
      expiresAt: Date.now() + PLAY_MODE_SETTLE_MS,
    };
    setMediaCommandError(null);
    setMediaState((current) => {
      if (current.activeSessionId !== target) return current;
      return {
        ...current,
        shuffleActive: change.shuffle !== undefined ? change.shuffle : current.shuffleActive,
        repeatMode: change.repeat !== undefined ? change.repeat : current.repeatMode,
      };
    });
    try {
      const result = await setMediaPlayMode(target, change);
      if (gen !== playModeGeneration.current) return;
      if (result.shuffleRejected || result.repeatRejected) {
        playModeIntent.current = null;
        setRejections((previous) => ({
          target,
          shuffleRejected: result.shuffleRejected || (previous?.target === target && previous.shuffleRejected),
          repeatRejected: result.repeatRejected || (previous?.target === target && previous.repeatRejected),
        }));
        if (mediaStateRef.current.activeSessionId === target) {
          setMediaCommandError("The media session rejected the play mode change.");
        }
        await refreshMediaState();
        return;
      }
      playModeRefreshTimer.current = window.setTimeout(() => {
        if (gen === playModeGeneration.current) void refreshMediaState();
      }, PLAY_MODE_REFRESH_DELAY_MS);
    } catch (error) {
      console.error("Failed to change play mode", error);
      if (gen !== playModeGeneration.current) return;
      playModeIntent.current = null;
      if (mediaStateRef.current.activeSessionId === target) setMediaCommandError(String(error));
      await refreshMediaState();
    }
  }, [mediaStateRef, playModeIntent, refreshMediaState, setMediaCommandError, setMediaState, stateWithCapabilities]);

  return { setVolume, setPlayMode, stateWithCapabilities };
}
