import { clamp } from "../../utils/number.ts";

/** WheelEvent.deltaMode constants (defined here so this module runs in Node without DOM globals). */
export const WHEEL_DELTA_PIXEL = 0;
export const WHEEL_DELTA_LINE = 1;
export const WHEEL_DELTA_PAGE = 2;

/** One line in DOM_DELTA_LINE mode, converted to pixels. */
export const VOLUME_WHEEL_LINE_PX = 16;
/** One mouse wheel notch threshold (in px); >= this steps immediately by one step (2%). */
export const VOLUME_WHEEL_NOTCH_PX = 50;
/** Accumulated touchpad delta (in px) required to step by 2%. */
export const VOLUME_WHEEL_TOUCHPAD_PX = 100;
/** One volume step (2%; user, 2026-12-03: 5% per notch was too coarse). */
export const VOLUME_WHEEL_STEP = 0.02;

export type VolumeWheelEventLike = {
  deltaY: number;
  deltaMode: number;
  ctrlKey?: boolean;
};

export type VolumeWheelState = {
  accumulator: number;
};

export const IDLE_VOLUME_WHEEL: VolumeWheelState = { accumulator: 0 };

export type VolumeWheelResult = {
  state: VolumeWheelState;
  volume: number;
  /** Number of +2% (positive) or -2% (negative) steps triggered by this event. */
  steps: number;
  /** True when the clamped 1%-aligned volume differs from the input volume. */
  changed: boolean;
  /** True when the event was consumed (non-ctrl, non-zero deltaY). */
  handled: boolean;
};

/** Clamps a volume to [0, 1] and rounds to 1% precision. */
export function normalizeVolume(level: number): number {
  if (!Number.isFinite(level)) return 0;
  return Math.round(clamp(level, 0, 1) * 100) / 100;
}

/**
 * Applies one wheel event to the current system volume:
 * - Ctrl+wheel (zoom gesture) is ignored.
 * - DOM_DELTA_LINE converts at 16 px/line; DOM_DELTA_PAGE counts as one notch (2%).
 * - Mouse notches (|deltaPx| >= 50 px) step immediately by 2%.
 * - Smaller touchpad deltas accumulate until 100 px = 2%; reversing direction clears the accumulator.
 * - Scrolling up (deltaY < 0) raises volume; scrolling down lowers it; clamped to [0, 1] at 1% precision.
 */
export function applyVolumeWheel(
  state: VolumeWheelState,
  currentVolume: number,
  event: VolumeWheelEventLike,
): VolumeWheelResult {
  const baseVolume = normalizeVolume(currentVolume);
  if (event.ctrlKey || !Number.isFinite(event.deltaY) || event.deltaY === 0) {
    return { state, volume: baseVolume, steps: 0, changed: false, handled: false };
  }

  let steps = 0;
  let accumulator = state.accumulator;

  if (event.deltaMode === WHEEL_DELTA_PAGE) {
    steps = event.deltaY < 0 ? 1 : -1;
    accumulator = 0;
  } else {
    const deltaPx = event.deltaMode === WHEEL_DELTA_LINE
      ? event.deltaY * VOLUME_WHEEL_LINE_PX
      : event.deltaY;

    if (Math.abs(deltaPx) >= VOLUME_WHEEL_NOTCH_PX) {
      steps = deltaPx < 0 ? 1 : -1;
      accumulator = 0;
    } else {
      if (accumulator !== 0 && Math.sign(accumulator) !== Math.sign(deltaPx)) {
        accumulator = 0;
      }
      accumulator += deltaPx;
      const notches = Math.trunc(accumulator / VOLUME_WHEEL_TOUCHPAD_PX);
      accumulator -= notches * VOLUME_WHEEL_TOUCHPAD_PX;
      if (Object.is(accumulator, -0)) accumulator = 0;
      steps = notches === 0 ? 0 : -notches;
    }
  }

  const basePercent = Math.round(baseVolume * 100);
  const nextPercent = clamp(basePercent + steps * Math.round(VOLUME_WHEEL_STEP * 100), 0, 100);
  const volume = nextPercent / 100;

  return {
    state: { accumulator },
    volume,
    steps,
    changed: volume !== baseVolume,
    handled: true,
  };
}
