import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { Volume1, Volume2, VolumeX } from "lucide-react";
import { useTranslation } from "../../i18n";
import { clamp } from "../../utils/number";
import type { MediaState } from "./api";
import { useVolumeWheel } from "./useVolumeWheel";
import { normalizeVolume } from "./volumeWheel";
import "./MusicVolumeControl.css";

const KEY_STEP = 0.05;
const FALLBACK_RESTORE_VOLUME = 0.5;
const WHEEL_REVEAL_MS = 1000;

export type MusicVolumeControlProps = {
  mediaState: Pick<MediaState, "volume">;
  onSetVolume?: (level: number) => void;
  /** Keeps the slider expanded briefly when the panel handles a wheel gesture. */
  revealed?: boolean;
};

/**
 * System master volume control pinned to the right of the music transport row.
 * Resting state is a single speaker icon; hovering, focusing, dragging, or scrolling the panel
 * expands a 72px horizontal slider to the left without shifting the centered transport controls.
 */
export function MusicVolumeControl({
  mediaState,
  onSetVolume,
  revealed = false,
}: MusicVolumeControlProps) {
  const t = useTranslation();
  const rootRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const lastNonZeroRef = useRef(FALLBACK_RESTORE_VOLUME);
  const revealTimerRef = useRef<number | undefined>(undefined);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [wheelRevealed, setWheelRevealed] = useState(false);
  const [dragVolume, setDragVolume] = useState<number | null>(null);

  const available = Number.isFinite(mediaState.volume) && mediaState.volume >= 0;
  const volume = available ? normalizeVolume(mediaState.volume) : 0;
  const displayVolume = dragVolume ?? volume;
  const percent = Math.round(displayVolume * 100);
  const canControl = available && Boolean(onSetVolume);
  const expanded = available && (hovered || focused || dragVolume !== null || revealed || wheelRevealed);

  useEffect(() => () => window.clearTimeout(revealTimerRef.current), []);

  const revealFromWheel = useCallback(() => {
    setWheelRevealed(true);
    window.clearTimeout(revealTimerRef.current);
    revealTimerRef.current = window.setTimeout(() => setWheelRevealed(false), WHEEL_REVEAL_MS);
  }, []);

  const handleWheelVolume = useCallback((level: number) => {
    onSetVolume?.(level);
  }, [onSetVolume]);

  useVolumeWheel({
    targetRef: rootRef,
    enabled: canControl,
    volume,
    onVolumeChange: handleWheelVolume,
    onFeedback: revealFromWheel,
    stopPropagation: true,
  });

  useEffect(() => {
    if (available && volume > 0 && dragVolume === null) {
      lastNonZeroRef.current = volume;
    }
  }, [available, dragVolume, volume]);

  const pointerVolume = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return displayVolume;
    return normalizeVolume((clientX - rect.left) / rect.width);
  };

  const handleMuteToggle = () => {
    if (!canControl || !onSetVolume) return;
    if (displayVolume > 0) {
      lastNonZeroRef.current = displayVolume;
      onSetVolume(0);
    } else {
      onSetVolume(lastNonZeroRef.current > 0 ? lastNonZeroRef.current : FALLBACK_RESTORE_VOLUME);
    }
  };

  const handleSliderKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!canControl || !onSetVolume) return;
    const nextMap: Record<string, number> = {
      ArrowLeft: normalizeVolume(displayVolume - KEY_STEP),
      ArrowDown: normalizeVolume(displayVolume - KEY_STEP),
      ArrowRight: normalizeVolume(displayVolume + KEY_STEP),
      ArrowUp: normalizeVolume(displayVolume + KEY_STEP),
      Home: 0,
      End: 1,
    };
    const next = nextMap[event.key];
    if (next === undefined) return;
    event.preventDefault();
    onSetVolume(next);
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !canControl || !onSetVolume) return;
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* Drag still works while the pointer stays over the slider. */
    }
    const next = pointerVolume(event.clientX);
    draggingRef.current = true;
    setDragVolume(next);
    onSetVolume(next);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || !onSetVolume) return;
    const next = pointerVolume(event.clientX);
    setDragVolume(next);
    onSetVolume(next);
  };

  const handlePointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    const next = pointerVolume(event.clientX);
    setDragVolume(null);
    onSetVolume?.(next);
  };

  const Icon = !available || displayVolume <= 0
    ? VolumeX
    : displayVolume < 0.5
      ? Volume1
      : Volume2;

  const buttonLabel = !available
    ? t.music.systemVolumeUnavailable
    : displayVolume <= 0
      ? t.music.systemVolumeUnmute
      : t.music.systemVolumeMute(percent);

  const className = [
    "music-volume",
    expanded ? "music-volume--expanded" : "",
    dragVolume !== null ? "music-volume--dragging" : "",
  ].filter(Boolean).join(" ");

  const ratio = clamp(percent / 100, 0, 1);
  const style = {
    "--music-volume": `${clamp(percent, 0, 100)}%`,
    "--music-volume-ratio": String(ratio),
  } as CSSProperties;

  return (
    <div
      ref={rootRef}
      className={className}
      style={style}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setFocused(false);
        }
      }}
    >
      <button
        className="music-control-button music-control-button--side music-volume__button"
        type="button"
        aria-label={buttonLabel}
        disabled={!available}
        onClick={handleMuteToggle}
      >
        <Icon size={20} strokeWidth={2} />
      </button>

      <div className="music-volume__tray" aria-hidden={!expanded}>
        <div className="music-volume__tray-inner">
          <div
            className="music-volume__slider"
            role="slider"
            tabIndex={canControl && expanded ? 0 : -1}
            aria-label={t.music.systemVolume}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-valuetext={`${percent}%`}
            aria-disabled={!canControl || undefined}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={() => {
              draggingRef.current = false;
              setDragVolume(null);
            }}
            onKeyDown={handleSliderKeyDown}
          >
            <div ref={trackRef} className="music-volume__track">
              <span className="music-volume__fill" />
            </div>
            <span className="music-volume__knob" aria-hidden="true" />
          </div>
          <span className="music-volume__value" aria-hidden="true">
            {percent}%
          </span>
        </div>
      </div>
    </div>
  );
}
