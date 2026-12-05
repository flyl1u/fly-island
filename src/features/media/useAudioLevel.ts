import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { getAudioLevel, type MediaState } from "./api";
import { isIslandMoving } from "../../lib/islandMotion";
import { AUDIO_ACTIVE_THRESHOLD } from "./mediaState";

/** Polls the output audio level every 500ms while `enabled` and folds it into the media state for the waveform. */
export function useAudioLevel(
  setMediaState: Dispatch<SetStateAction<MediaState>>,
  enabled = true,
) {
  const isRefreshingAudioLevel = useRef(false);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    let didCancel = false;

    const refreshAudioLevel = async () => {
      if (didCancel || isRefreshingAudioLevel.current) {
        return;
      }

      isRefreshingAudioLevel.current = true;

      try {
        const audioLevel = await getAudioLevel();

        if (didCancel) {
          return;
        }

        setMediaState((currentState) => {
          if (currentState.playbackStatus !== "playing") return currentState;

          const decayedPeak = currentState.audioPeak * 0.82;
          const nextPeak = audioLevel.active
            ? Math.max(decayedPeak, audioLevel.peak)
            : decayedPeak;
          const audioActive =
            (audioLevel.active || nextPeak > AUDIO_ACTIVE_THRESHOLD * 1.5);
          const audioPeak = audioActive ? nextPeak : 0;

          if (
            currentState.audioActive === audioActive &&
            currentState.audioPeak === audioPeak
          ) {
            return currentState;
          }

          return {
            ...currentState,
            audioActive,
            audioPeak,
          };
        });
      } catch (error) {
        console.error("Failed to read audio level", error);
      } finally {
        isRefreshingAudioLevel.current = false;
      }
    };

    // Not while the island changes shape (a poll re-renders it), the first read included: the
    // level switches on as the island closes.
    if (!document.hidden && !isIslandMoving()) void refreshAudioLevel();

    const interval = window.setInterval(() => {
      if (!document.hidden && !isIslandMoving()) void refreshAudioLevel();
    }, 500);
    const onVisibility = () => {
      if (!document.hidden && !isIslandMoving()) void refreshAudioLevel();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      didCancel = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled, setMediaState]);
}
