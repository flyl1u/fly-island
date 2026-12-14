import assert from "node:assert/strict";
import test from "node:test";
import {
  cropPhysicalRect,
  fitDisplaySize,
  pinDrawSize,
  pinGlowPixels,
} from "../../src/features/screenshot/imageQuality.ts";

test("cropPhysicalRect clamps edge rounding inside physical frame bounds on fractional DPI", () => {
  // 2560x1600 @ 150% DPI has integer CSS viewport 1707x1067
  const scaleX = 2560 / 1707;
  const scaleY = 1600 / 1067;
  const full = cropPhysicalRect({ x: 0, y: 0, width: 1707, height: 1067 }, scaleX, scaleY, 2560, 1600);
  assert.deepEqual(full, { x: 0, y: 0, width: 2560, height: 1600 });

  // Edge selection where naive round(x*s)+round(w*s) would exceed frame width by 1px
  const edge = cropPhysicalRect({ x: 0.4, y: 0.4, width: 1706.4, height: 1066.4 }, 1.5, 1.5, 2560, 1600);
  assert.ok(edge.x + edge.width <= 2560);
  assert.ok(edge.y + edge.height <= 1600);
  assert.equal(edge.width, 2559);
  assert.equal(edge.height, 1599);
});

test("fitDisplaySize keeps 1:1 physical pixels on HiDPI without upscaling small captures", () => {
  // 500x301 physical px capture on 150% DPI inside a 600x400 CSS preview pane
  const fit = fitDisplaySize(500, 301, 600, 400, 1.5);
  assert.equal(fit.physicalWidth, 500);
  assert.equal(fit.physicalHeight, 301);
  assert.equal(fit.isNative, true);
  assert.ok(Math.abs(fit.width * 1.5 - 500) < 1e-6);
  assert.ok(Math.abs(fit.height * 1.5 - 301) < 1e-6);

  // Oversized 2400x1600 capture in a 500x400 CSS pane at 150% DPI (750x600 physical pane) scales down cleanly
  const shrunk = fitDisplaySize(2400, 1600, 500, 400, 1.5);
  assert.equal(shrunk.isNative, false);
  assert.equal(shrunk.physicalWidth, 750);
  assert.equal(shrunk.physicalHeight, 500);
  assert.equal(shrunk.width, 500);
  assert.ok(Math.abs(shrunk.height - 500 / 1.5) < 1e-6);
});

test("pinDrawSize snaps to exact 1:1 physical pixels on fractional DPI and scales cleanly when zoomed", () => {
  assert.equal(pinGlowPixels(1.5), 12);
  assert.equal(pinGlowPixels(1.25), 10);
  assert.equal(pinGlowPixels(1.75), 14);

  // 601x401 capture with 12px glow on each side -> 625x425 window; even +/-1px drift stays exact 1:1
  const exact = pinDrawSize(601, 401, 625, 425, 1.5);
  assert.deepEqual(exact, { width: 601, height: 401, glow: 12, isNative: true });

  const drifted = pinDrawSize(601, 401, 626, 424, 1.5);
  assert.deepEqual(drifted, { width: 601, height: 401, glow: 12, isNative: true });

  // Zoomed out to 50%
  const zoomedOut = pinDrawSize(600, 400, 324, 224, 1.5);
  assert.deepEqual(zoomedOut, { width: 300, height: 200, glow: 12, isNative: false });
});
