import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { setMediaPlayMode, setMediaVolume, type MediaState, type PlayModeRejections } from "./api";
import { playModeChange, type PlayMode } from "./playMode";
import { createTrailingThrottle, subscribeVolumeSync } from "./volumeThrottle";
import { normalizeVolume } from "./volumeWheel";

export type VolumeIntent = { volume: number; expiresAt: number };

/** Optimistic volume and session-scoped play mode controls for `useMediaState`. */
export function useMediaControls(
  mediaState: MediaState,
  mediaStateRef: MutableRefObject<MediaState>,
  volumeIntent: MutableRefObject<VolumeIntent | null>,
  setMediaState: Dispatch<SetStateAction<MediaState>>,
  setMediaCommandError: Dispatch<SetStateAction<string | null>>,
  refreshMediaState: () => Promise<void>,
) {
  const volumeGeneration = useRef(0);
  const volumeRollback = useRef<number | null>(null);
  const playModePending = useRef(false);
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
    if (!target || playModePending.current) return;
    const change = playModeChange(stateWithCapabilities, mode);
    if (change.shuffle === undefined && change.repeat === undefined) return;
    playModePending.current = true;
    setMediaCommandError(null);
    try {
      const result = await setMediaPlayMode(target, change);
      if (result.shuffleRejected || result.repeatRejected) {
        setRejections((previous) => ({
          target,
          shuffleRejected: result.shuffleRejected || (previous?.target === target && previous.shuffleRejected),
          repeatRejected: result.repeatRejected || (previous?.target === target && previous.repeatRejected),
        }));
        if (mediaStateRef.current.activeSessionId === target) {
          setMediaCommandError("The media session rejected the play mode change.");
        }
      }
    } catch (error) {
      console.error("Failed to change play mode", error);
      if (mediaStateRef.current.activeSessionId === target) setMediaCommandError(String(error));
    } finally {
      await refreshMediaState();
      playModePending.current = false;
    }
  }, [mediaStateRef, refreshMediaState, setMediaCommandError, stateWithCapabilities]);

  return { setVolume, setPlayMode, stateWithCapabilities };
}
