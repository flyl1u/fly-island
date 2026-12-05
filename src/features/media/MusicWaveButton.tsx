import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "../../i18n";
import { clamp } from "../../utils/number";
import { setMediaVolume } from "./api";
import { useVolumeWheel } from "./useVolumeWheel";
import { useMusicSpectrum } from "./useMusicSpectrum";
import { createTrailingThrottle, publishVolumeSync } from "./volumeThrottle";
import "./MusicWaveButton.css";

const VOLUME_FEEDBACK_MS = 1000;
const VOLUME_SYNC_LOCK_MS = 600;
const BARS = [
  { rest: 0.16, offset: -2, fallbackGain: 0.84 },
  { rest: 0.29, offset: 1, fallbackGain: 0.70 },
  { rest: 0.38, offset: 0, fallbackGain: 0.86 },
  { rest: 0.28, offset: -1, fallbackGain: 0.73 },
  { rest: 0.16, offset: 2, fallbackGain: 0.81 },
];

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
  /** False while the collapsed bar is hidden, releasing the audio capture. */
  active?: boolean;
  audioPeak: number;
  volume?: number;
  label: string;
  onClick: () => void;
}) {
  const t = useTranslation();
  const buttonRef = useRef<HTMLButtonElement>(null);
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
  const animating = isPlaying && active;
  useMusicSpectrum(buttonRef, animating);
  const liftedPeak = Math.log1p(clamp(audioPeak, 0, 1) * 150) / Math.log1p(150);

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
      {BARS.map(({ rest, offset, fallbackGain }, index) => (
        <span
          key={index}
          className="music-wave-button__bar"
          style={
            {
              "--wave-rest": rest,
              "--wave-offset": `${offset}px`,
              "--wave-fallback": animating ? 0.14 + liftedPeak * fallbackGain : rest,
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
