import assert from "node:assert/strict";
import test from "node:test";
import {
  MARQUEE_BASE_SPEED_PX_PER_SEC,
  MARQUEE_HOLD_MS,
  MARQUEE_MAX_SPEED_PX_PER_SEC,
  lyricLineDurationMs,
  planLyricMarquee,
} from "../../src/features/media/lyrics/lyricMarquee.ts";
import { DEFAULT_LYRICS_SETTINGS, normalizeLyricsSettings } from "../../src/features/media/lyrics/lyricsSettings.ts";
import { DEFAULT_SETTINGS, normalizeSettings } from "../../src/features/appearance/settings.ts";

test("lyricMarquee setting defaults off and rejects non-boolean values", () => {
  assert.equal(DEFAULT_LYRICS_SETTINGS.lyricMarquee, false);
  assert.equal(DEFAULT_SETTINGS.lyricMarquee, false);
  assert.equal(normalizeLyricsSettings(null).lyricMarquee, false);
  assert.equal(normalizeLyricsSettings({}).lyricMarquee, false);
  assert.equal(normalizeLyricsSettings({ lyricMarquee: "true" }).lyricMarquee, false);
  assert.equal(normalizeLyricsSettings({ lyricMarquee: 1 }).lyricMarquee, false);
  assert.equal(normalizeLyricsSettings({ lyricMarquee: true }).lyricMarquee, true);
  assert.equal(normalizeSettings({ lyricMarquee: true }).lyricMarquee, true);
  assert.equal(normalizeSettings({ lyricMarquee: false }).lyricMarquee, false);
});

test("lines that fit, tiny subpixel jitter, invalid widths or disabled switch stay still", () => {
  assert.equal(planLyricMarquee({ enabled: false, containerWidth: 160, contentWidth: 320, lineDurationMs: 5000 }).scrolls, false);
  assert.equal(planLyricMarquee({ enabled: true, containerWidth: 200, contentWidth: 200, lineDurationMs: 5000 }).scrolls, false);
  assert.equal(planLyricMarquee({ enabled: true, containerWidth: 200, contentWidth: 140, lineDurationMs: 5000 }).scrolls, false);
  assert.equal(planLyricMarquee({ enabled: true, containerWidth: 200, contentWidth: 200.4, lineDurationMs: 5000 }).scrolls, false);
  assert.equal(planLyricMarquee({ enabled: true, containerWidth: 0, contentWidth: 240, lineDurationMs: 5000 }).scrolls, false);
  assert.equal(planLyricMarquee({ enabled: true, containerWidth: Number.NaN, contentWidth: 240, lineDurationMs: 5000 }).scrolls, false);
});

test("timed lines with enough room scroll once at base speed with 1s holds", () => {
  const plan = planLyricMarquee({ enabled: true, containerWidth: 180, contentWidth: 288, lineDurationMs: 6000 });
  assert.equal(plan.scrolls, true);
  assert.equal(plan.distancePx, 108);
  assert.equal(plan.startHoldMs, MARQUEE_HOLD_MS);
  assert.equal(plan.endHoldMs, MARQUEE_HOLD_MS);
  assert.equal(plan.scrollMs, 3000);
  assert.equal(Math.round(plan.speedPxPerSec), MARQUEE_BASE_SPEED_PX_PER_SEC);
  assert.equal(plan.passes, 1);
  assert.equal(plan.returnToStart, false);
});

test("short timed lines speed up so the tail finishes before the next line, within the speed cap", () => {
  const tight = planLyricMarquee({ enabled: true, containerWidth: 160, contentWidth: 340, lineDurationMs: 4000 });
  assert.equal(tight.scrolls, true);
  assert.equal(tight.distancePx, 180);
  assert.ok(tight.speedPxPerSec > MARQUEE_BASE_SPEED_PX_PER_SEC);
  assert.ok(tight.startHoldMs + tight.scrollMs + tight.endHoldMs <= 4000);
  assert.equal(tight.passes, 1);

  // Brief line shortens holds proportionally instead of crowding scroll to zero.
  const brief = planLyricMarquee({ enabled: true, containerWidth: 160, contentWidth: 260, lineDurationMs: 2000 });
  assert.equal(brief.startHoldMs, 500);
  assert.equal(brief.endHoldMs, 500);
  assert.equal(brief.scrollMs, 1000);
  assert.equal(brief.speedPxPerSec, 100);

  // Extreme overflow respects the maximum speed cap.
  const extreme = planLyricMarquee({ enabled: true, containerWidth: 100, contentWidth: 900, lineDurationMs: 2000 });
  assert.ok(extreme.speedPxPerSec <= MARQUEE_MAX_SPEED_PX_PER_SEC + 1);
});

test("long timed lines scroll once and rest on the tail, even with time to spare", () => {
  const plan = planLyricMarquee({ enabled: true, containerWidth: 180, contentWidth: 252, lineDurationMs: 12000 });
  assert.equal(plan.scrolls, true);
  assert.equal(plan.passes, 1);
  assert.equal(plan.returnToStart, false);
});

test("untimed fallback text uses base speed, scrolls once, and rests on the tail", () => {
  const plan = planLyricMarquee({ enabled: true, containerWidth: 160, contentWidth: 268, lineDurationMs: null });
  assert.equal(plan.scrolls, true);
  assert.equal(plan.distancePx, 108);
  assert.equal(plan.startHoldMs, MARQUEE_HOLD_MS);
  assert.equal(plan.endHoldMs, MARQUEE_HOLD_MS);
  assert.equal(plan.scrollMs, 3000);
  assert.equal(Math.round(plan.speedPxPerSec), MARQUEE_BASE_SPEED_PX_PER_SEC);
  assert.equal(plan.passes, 1);
  assert.equal(plan.returnToStart, false);
});

test("lyricLineDurationMs reads the gap to the next line or song end, else null", () => {
  const lines = [{ timeMs: 1000 }, { timeMs: 5500 }, { timeMs: 12000 }];
  assert.equal(lyricLineDurationMs(lines, 0, 30_000), 4500);
  assert.equal(lyricLineDurationMs(lines, 1, 30_000), 6500);
  assert.equal(lyricLineDurationMs(lines, 2, 30_000), 18_000);
  assert.equal(lyricLineDurationMs(lines, 2, 0), null);
  assert.equal(lyricLineDurationMs(lines, -1, 30_000), null);
  assert.equal(lyricLineDurationMs(null, 0, 30_000), null);
});
