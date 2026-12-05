import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "../../i18n";
import { clamp } from "../../utils/number";
import { setMediaVolume } from "./api";
import { useVolumeWheel } from "./useVolumeWheel";
import { createTrailingThrottle, publishVolumeSync } from "./volumeThrottle";
import "./MusicWaveButton.css";

const VOLUME_FEEDBACK_MS = 1000;
const VOLUME_SYNC_LOCK_MS = 600;

export function MusicWaveButton({
  isAvailable,
  isPlaying,
  active = true,
  audioPeak,
  volume = -1,
  label,
  onClick,
}: {
  isAvailable: boolean;
  isPlaying: boolean;
  /** False while the collapsed bar is hidden (expanded or tucked), pausing the 10 Hz wave timer. */
  active?: boolean;
  audioPeak: number;
  volume?: number;
  label: string;
  onClick: () => void;
}) {
  const t = useTranslation();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [phase, setPhase] = useState(0);
  const [optimisticVolume, setOptimisticVolume] = useState<number | null>(null);
  const [showingVolume, setShowingVolume] = useState(false);
  const wheelLockUntilRef = useRef(0);
  const feedbackTimerRef = useRef<number | undefined>(undefined);
  const volumeGenRef = useRef(0);

  const externalVolume = Number.isFinite(volume) && volume >= 0 ? clamp(volume, 0, 1) : -1;
  const effectiveVolume = optimisticVolume ?? externalVolume;
  const volumeAvailable = effectiveVolume >= 0;

  useEffect(() => {
    if (Date.now() >= wheelLockUntilRef.current) {
      setOptimisticVolume(null);
    }
  }, [volume]);

  const sendVolume = useCallback((level: number) => {
    const gen = volumeGenRef.current;
    void setMediaVolume(level)
      .then((next) => {
        if (gen !== volumeGenRef.current) return;
        if (Date.now() >= wheelLockUntilRef.current) {
          const synced = next.volume >= 0 ? clamp(next.volume, 0, 1) : null;
          setOptimisticVolume(synced);
          if (synced !== null) publishVolumeSync(synced);
        }
      })
      .catch((error) => {
        console.error("Failed to set system volume from waveform", error);
        if (gen === volumeGenRef.current) {
          setOptimisticVolume(null);
        }
      });
  }, []);

  const throttleRef = useRef(createTrailingThrottle(sendVolume));
  useEffect(() => {
    const throttle = throttleRef.current;
    return () => {
      throttle.cancel();
      window.clearTimeout(feedbackTimerRef.current);
    };
  }, []);

  const showVolumeFeedback = useCallback(() => {
    setShowingVolume(true);
    window.clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = window.setTimeout(() => setShowingVolume(false), VOLUME_FEEDBACK_MS);
  }, []);

  const handleWheelVolume = useCallback((nextVolume: number) => {
    wheelLockUntilRef.current = Date.now() + VOLUME_SYNC_LOCK_MS;
    volumeGenRef.current += 1;
    setOptimisticVolume(nextVolume);
    publishVolumeSync(nextVolume);
    throttleRef.current.call(nextVolume);
  }, []);

  const shouldIgnoreWheel = useCallback(() => {
    const button = buttonRef.current;
    return !button || Boolean(button.closest(".island--tucked, .island--expanded, [inert]"));
  }, []);

  useVolumeWheel({
    targetRef: buttonRef,
    enabled: volumeAvailable,
    volume: effectiveVolume,
    onVolumeChange: handleWheelVolume,
    onFeedback: showVolumeFeedback,
    stopPropagation: true,
    shouldIgnore: shouldIgnoreWheel,
  });

  const className = [
    "music-wave-button",
    isAvailable ? "music-wave-button--available" : "music-wave-button--idle",
    isPlaying ? "music-wave-button--playing" : "music-wave-button--paused",
    showingVolume ? "music-wave-button--volume" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const prefersReducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Only playing music on a visible collapsed bar moves the bars. A paused player or hidden bar
  // used to keep them breathing, repainting the island several times a second for nothing.
  const shouldAnimate = isPlaying && active && !prefersReducedMotion;

  useEffect(() => {
    if (!shouldAnimate) {
      setPhase(0);
      return;
    }

    let interval: number | undefined;
    const sync = () => {
      window.clearInterval(interval);
      interval = undefined;
      if (document.hidden) return;
      // 10 frames a second; the bars' 100ms CSS transition fills in between.
      interval = window.setInterval(() => setPhase(performance.now() / 260), 100);
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [shouldAnimate]);

  const liftedPeak = isPlaying
    ? clamp(Math.log1p(clamp(audioPeak, 0, 1) * 150) / Math.log1p(150), 0, 1)
    : 0;
  const barScales = [0.34, 0.72, 0.48, 0.86, 0.42].map((bar, index) => {
    const floor = isAvailable ? 0.22 : 0.12;
    const breath = shouldAnimate ? 0.07 + Math.sin(phase + index * 0.82) * 0.045 : 0;
    const movement =
      liftedPeak *
      (0.26 + bar * 1.02) *
      (0.82 + Math.sin(phase * (1.15 + index * 0.08) + index * 1.7) * 0.24);

    return clamp(floor + breath + movement, 0.12, 1.22);
  });

  const volumePercent = volumeAvailable ? Math.round(effectiveVolume * 100) : null;
  const buttonLabel = volumePercent !== null
    ? `${label} · ${t.music.systemVolumePercent(volumePercent)}`
    : label;

  return (
    <button
      ref={buttonRef}
      className={className}
      type="button"
      aria-label={buttonLabel}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
    >
      {barScales.map((scale, index) => (
        <span
          key={index}
          className="music-wave-button__bar"
          style={
            {
              "--wave-scale": scale.toFixed(3),
              "--wave-opacity": (0.42 + scale * 0.52).toFixed(3),
            } as CSSProperties
          }
        />
      ))}
      {showingVolume && volumePercent !== null && (
        <span className="music-wave-button__volume" aria-hidden="true">
          {volumePercent}%
        </span>
      )}
    </button>
  );
}
