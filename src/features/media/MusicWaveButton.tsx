import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { useTranslation } from "../../i18n";
import { isIslandMoving } from "../../lib/islandMotion";
import { clamp } from "../../utils/number";
import { listenAudioSpectrum, setAudioSpectrumActive, setMediaVolume } from "./api";
import { useVolumeWheel } from "./useVolumeWheel";
import { createTrailingThrottle, publishVolumeSync } from "./volumeThrottle";
import "./MusicWaveButton.css";

const VOLUME_FEEDBACK_MS = 1000;
const VOLUME_SYNC_LOCK_MS = 600;
const BAND_COUNT = 5;
/** Calm acoustic silhouette when paused or when reduced motion is preferred. */
const REST_SCALES = [0.22, 0.42, 0.56, 0.38, 0.24] as const;
const IDLE_SCALES = [0.16, 0.24, 0.3, 0.24, 0.16] as const;
/** Center-weighted contour for the non-Tauri / browser-demo fallback when loopback is absent. */
const FALLBACK_WEIGHTS = [0.46, 0.78, 0.96, 0.72, 0.42] as const;
const SPECTRUM_STALE_MS = 450;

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
  /** False while the collapsed bar is hidden (expanded or tucked), stopping audio capture and rAF. */
  active?: boolean;
  audioPeak: number;
  volume?: number;
  label: string;
  onClick: () => void;
}) {
  const t = useTranslation();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const barRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const currentScalesRef = useRef<number[]>([...REST_SCALES]);
  const targetBandsRef = useRef<number[]>([0, 0, 0, 0, 0]);
  const lastSpectrumAtRef = useRef(0);
  const audioPeakRef = useRef(audioPeak);
  audioPeakRef.current = audioPeak;
  const isAvailableRef = useRef(isAvailable);
  isAvailableRef.current = isAvailable;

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

  const prefersReducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const shouldAnimate = isPlaying && active && !prefersReducedMotion;

  const paintBars = useCallback((scales: readonly number[]) => {
    for (let i = 0; i < BAND_COUNT; i += 1) {
      const bar = barRefs.current[i];
      if (!bar) continue;
      const scale = clamp(scales[i] ?? 0.18, 0.14, 1);
      bar.style.transform = `scaleY(${scale.toFixed(3)})`;
      bar.style.opacity = (0.48 + scale * 0.52).toFixed(3);
    }
  }, []);

  // Subscribe to real WASAPI loopback spectrum only while visible and playing.
  useEffect(() => {
    if (!shouldAnimate || !isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void setAudioSpectrumActive(true).catch(() => {});
    void listenAudioSpectrum((bands) => {
      if (disposed || bands.length < BAND_COUNT) return;
      targetBandsRef.current = bands.slice(0, BAND_COUNT);
      lastSpectrumAtRef.current = performance.now();
    })
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
      void setAudioSpectrumActive(false).catch(() => {});
    };
  }, [shouldAnimate]);

  // Leaf rAF envelope loop: fast beat attack, smooth organic decay, zero React re-renders.
  useEffect(() => {
    if (!shouldAnimate) {
      const resting = isAvailable ? REST_SCALES : IDLE_SCALES;
      currentScalesRef.current = [...resting];
      paintBars(resting);
      return;
    }

    let rafId = 0;
    let lastTick = performance.now();
    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);
      if (document.hidden || isIslandMoving()) return;
      const dt = Math.min(0.05, Math.max(0.004, (now - lastTick) / 1000));
      lastTick = now;
      const hasLiveSpectrum = now - lastSpectrumAtRef.current <= SPECTRUM_STALE_MS;
      const peak = clamp(Math.log1p(clamp(audioPeakRef.current, 0, 1) * 140) / Math.log1p(140), 0, 1);
      const tSec = now / 1000;
      const scales = currentScalesRef.current;

      for (let i = 0; i < BAND_COUNT; i += 1) {
        let target: number;
        if (hasLiveSpectrum) {
          const band = clamp(targetBandsRef.current[i] ?? 0, 0, 1);
          // Subtle resting floor while playing so silent gaps stay poised without vanishing.
          target = 0.16 + band * 0.84;
        } else {
          // Organic fallback when loopback isn't present (browser preview / demo).
          const wave = 0.5 + 0.32 * Math.sin(tSec * (4.2 + i * 1.1) + i * 1.6)
            + 0.18 * Math.sin(tSec * (7.9 - i * 0.7) + i * 2.4);
          const floor = isAvailableRef.current ? 0.18 : 0.14;
          target = floor + peak * FALLBACK_WEIGHTS[i] * (0.35 + wave * 0.65);
        }
        const rate = target > scales[i] ? 26 : 9;
        const alpha = 1 - Math.exp(-rate * dt);
        scales[i] = clamp(scales[i] + (target - scales[i]) * alpha, 0.14, 1);
      }
      paintBars(scales);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [shouldAnimate, isAvailable, paintBars]);

  const className = [
    "music-wave-button",
    isAvailable ? "music-wave-button--available" : "music-wave-button--idle",
    isPlaying ? "music-wave-button--playing" : "music-wave-button--paused",
    showingVolume ? "music-wave-button--volume" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const staticScales = isAvailable ? REST_SCALES : IDLE_SCALES;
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
      {staticScales.map((scale, index) => (
        <span
          key={index}
          ref={(el) => { barRefs.current[index] = el; }}
          className="music-wave-button__bar"
          style={
            {
              transform: `scaleY(${scale.toFixed(3)})`,
              opacity: (0.48 + scale * 0.52).toFixed(3),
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
