/** Pure layout and timing math for scrolling long collapsed lyric lines. */

export const MARQUEE_MIN_OVERFLOW_PX = 2;
/** Comfortable reading speed when a line has plenty of time or no timing metadata. */
export const MARQUEE_BASE_SPEED_PX_PER_SEC = 36;
/** Upper speed cap so ultra-short lines remain legible instead of flashing past. */
export const MARQUEE_MAX_SPEED_PX_PER_SEC = 200;
/** Rest at the beginning and end of each scroll pass. */
export const MARQUEE_HOLD_MS = 1000;
/** Smooth fade-out / reset / fade-in when returning to the beginning. */
export const MARQUEE_RETURN_MS = 360;
/** Minimum travel duration so tiny overflows still glide smoothly. */
export const MARQUEE_MIN_SCROLL_MS = 400;

export type LyricMarqueePlan = {
  scrolls: boolean;
  /** Pixels to travel left (0 when `scrolls` is false). */
  distancePx: number;
  /** Rest at the start before sliding left. */
  startHoldMs: number;
  /** Duration of the constant-speed leftward slide. */
  scrollMs: number;
  /** Rest at the end after reaching the tail. */
  endHoldMs: number;
  /** Effective speed in px/s (0 when `scrolls` is false). */
  speedPxPerSec: number;
  /** Total forward passes to run (>= 1 when scrolling). */
  passes: number;
  /** Whether to fade back to the beginning and rest there after the final pass. */
  returnToStart: boolean;
};

const STILL_PLAN: LyricMarqueePlan = {
  scrolls: false,
  distancePx: 0,
  startHoldMs: 0,
  scrollMs: 0,
  endHoldMs: 0,
  speedPxPerSec: 0,
  passes: 0,
  returnToStart: false,
};

/**
 * Duration of the current timed line in ms, or null when showing untimed fallback text
 * (no lyrics, before the first line, or the last line without a known song duration).
 */
export function lyricLineDurationMs(
  lines: readonly { timeMs: number }[] | null | undefined,
  index: number,
  durationMs: number,
): number | null {
  if (!lines || index < 0 || index >= lines.length) return null;
  const current = lines[index];
  const next = lines[index + 1];
  if (next) return Math.max(0, next.timeMs - current.timeMs);
  if (durationMs > current.timeMs) return durationMs - current.timeMs;
  return null;
}

/**
 * Computes whether a collapsed lyric line should scroll, at what speed, how long to hold at each
 * end. Every line scrolls once and then rests on its tail.
 */
export function planLyricMarquee({
  enabled,
  containerWidth,
  contentWidth,
  lineDurationMs,
}: {
  enabled: boolean;
  containerWidth: number;
  contentWidth: number;
  lineDurationMs: number | null;
}): LyricMarqueePlan {
  const overflow = Math.ceil(contentWidth - containerWidth);
  if (
    !enabled ||
    !Number.isFinite(containerWidth) ||
    !Number.isFinite(contentWidth) ||
    containerWidth <= 0 ||
    overflow < MARQUEE_MIN_OVERFLOW_PX
  ) {
    return STILL_PLAN;
  }

  const baseScrollMs = Math.max(
    MARQUEE_MIN_SCROLL_MS,
    Math.round((overflow / MARQUEE_BASE_SPEED_PX_PER_SEC) * 1000),
  );

  // Untimed fallback (song title · artist): glide once at base speed and rest on the tail.
  if (lineDurationMs === null || !Number.isFinite(lineDurationMs) || lineDurationMs <= 0) {
    return {
      scrolls: true,
      distancePx: overflow,
      startHoldMs: MARQUEE_HOLD_MS,
      scrollMs: baseScrollMs,
      endHoldMs: MARQUEE_HOLD_MS,
      speedPxPerSec: (overflow / baseScrollMs) * 1000,
      passes: 1,
      returnToStart: false,
    };
  }

  // Keep full 1s rests when at least half the line remains for travel; shorten rests on brief lines.
  const holdMs = Math.min(MARQUEE_HOLD_MS, Math.floor(lineDurationMs * 0.25));
  const budgetMs = Math.max(MARQUEE_MIN_SCROLL_MS, lineDurationMs - holdMs * 2);
  const minScrollMs = Math.max(
    MARQUEE_MIN_SCROLL_MS,
    Math.round((overflow / MARQUEE_MAX_SPEED_PX_PER_SEC) * 1000),
  );
  const scrollMs = Math.max(minScrollMs, Math.min(baseScrollMs, budgetMs));

  return {
    scrolls: true,
    distancePx: overflow,
    startHoldMs: holdMs,
    scrollMs,
    endHoldMs: holdMs,
    speedPxPerSec: (overflow / scrollMs) * 1000,
    // One pass only: the line stays on its tail until the next line (owner, 2026-12-02).
    passes: 1,
    returnToStart: false,
  };
}
