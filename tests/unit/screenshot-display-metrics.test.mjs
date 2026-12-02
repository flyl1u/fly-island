import assert from "node:assert/strict";
import test from "node:test";
import { screenshotScale } from "../../src/features/screenshot/displayMetrics.ts";
import { overlayWindows } from "../../src/features/screenshot/geometry.ts";

test("source pixels map immediately at every Windows scale and after hidden monitor changes", () => {
  const frame = { width: 3840, height: 2160 };
  for (const dpi of [1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 3]) {
    const viewport = { width: Math.round(frame.width / dpi), height: Math.round(frame.height / dpi) };
    const ratio = screenshotScale(frame, viewport);
    assert.equal(Math.round(viewport.width * ratio.x), frame.width);
    assert.equal(Math.round(viewport.height * ratio.y), frame.height);
  }
  assert.deepEqual(screenshotScale(frame, { width: 1920, height: 1080 }), { x: 2, y: 2 });
  assert.deepEqual(screenshotScale(frame, { width: 0, height: 0 }), { x: 3840, y: 2160 });
});
test("native capture uses separate horizontal and vertical ratios for fractional-size viewports", () => {
  const region = { x: -1366, y: 200, width: 1366, height: 768 };
  const { x: sx, y: sy } = screenshotScale(region, { width: 1093, height: 614 });
  assert.notEqual(Math.round(614 * sx), 768);
  const [full] = overlayWindows([region], region, sx, sy);
  assert.equal(Math.round(full.width * sx), 1366);
  assert.equal(Math.round(full.height * sy), 768);
});
