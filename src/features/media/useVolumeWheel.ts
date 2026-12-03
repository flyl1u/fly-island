import { useEffect, useRef, type RefObject } from "react";
import { applyVolumeWheel, IDLE_VOLUME_WHEEL } from "./volumeWheel";

type UseVolumeWheelOptions = {
  targetRef: RefObject<HTMLElement | null>;
  enabled: boolean;
  volume: number;
  onVolumeChange: (nextVolume: number) => void;
  onFeedback?: (nextVolume: number) => void;
  stopPropagation?: boolean;
  shouldIgnore?: (event: WheelEvent) => boolean;
};

/**
 * Attaches a non-passive native `wheel` listener (bubble phase) to `targetRef` so wheel gestures
 * adjust system volume with the shared step/accumulator rules without leaking to parent wheel
 * handlers when `stopPropagation` is set.
 */
export function useVolumeWheel({
  targetRef,
  enabled,
  volume,
  onVolumeChange,
  onFeedback,
  stopPropagation = false,
  shouldIgnore,
}: UseVolumeWheelOptions) {
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const onVolumeChangeRef = useRef(onVolumeChange);
  onVolumeChangeRef.current = onVolumeChange;
  const onFeedbackRef = useRef(onFeedback);
  onFeedbackRef.current = onFeedback;
  const stopPropagationRef = useRef(stopPropagation);
  stopPropagationRef.current = stopPropagation;
  const shouldIgnoreRef = useRef(shouldIgnore);
  shouldIgnoreRef.current = shouldIgnore;
  const wheelStateRef = useRef(IDLE_VOLUME_WHEEL);

  useEffect(() => {
    if (!enabled) {
      wheelStateRef.current = IDLE_VOLUME_WHEEL;
    }
  }, [enabled]);

  useEffect(() => {
    const element = targetRef.current;
    if (!element) return;

    const handleWheel = (event: WheelEvent) => {
      if (!enabledRef.current || event.ctrlKey) return;
      if (!Number.isFinite(volumeRef.current) || volumeRef.current < 0) return;
      if (shouldIgnoreRef.current?.(event)) return;

      const result = applyVolumeWheel(wheelStateRef.current, volumeRef.current, event);
      wheelStateRef.current = result.state;
      if (!result.handled) return;

      event.preventDefault();
      if (stopPropagationRef.current) {
        event.stopPropagation();
      }
      if (result.steps !== 0) {
        volumeRef.current = result.volume;
        onFeedbackRef.current?.(result.volume);
        if (result.changed) {
          onVolumeChangeRef.current(result.volume);
        }
      }
    };

    element.addEventListener("wheel", handleWheel, { passive: false });
    return () => element.removeEventListener("wheel", handleWheel);
  }, [targetRef]);
}
