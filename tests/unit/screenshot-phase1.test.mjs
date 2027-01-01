import assert from "node:assert/strict";
import test from "node:test";
import { aspectValue, fitAspectInside, rectWithAspect } from "../../src/features/screenshot/aspectRatio.ts";
import { detectPanelRect, snapCandidates } from "../../src/features/screenshot/panelRegion.ts";
import { lastRegionFor, rememberLastRegion } from "../../src/features/screenshot/lastRegion.ts";
import { drawAnnotation, nodePoints } from "../../src/features/screenshot/annotations.ts";
import { hitAnnotation, patchAnnotation, resizeAnnotation } from "../../src/features/screenshot/annotationEditing.ts";
import { DEFAULT_SCREENSHOT_SETTINGS, normalizeScreenshotSettings } from "../../src/features/screenshot/storage.ts";

test("aspect ratio presets lock drag proportions and stay inside screen edges", () => {
  assert.equal(aspectValue("free"), null);
  assert.equal(aspectValue("4:3"), 4 / 3);
  const square = rectWithAspect({ x: 100, y: 100 }, { x: 260, y: 180 }, 1, 800, 600);
  assert.equal(Math.round(square.width), Math.round(square.height));
  const upwardLeft = rectWithAspect({ x: 50, y: 80 }, { x: -40, y: 20 }, 2, 400, 300);
  assert.ok(upwardLeft.x >= 0 && upwardLeft.y >= 0 && upwardLeft.width <= 50 && upwardLeft.height <= 80);
  assert.ok(Math.abs(upwardLeft.width / upwardLeft.height - 2) < 1e-6);
  const centered = fitAspectInside({ x: 100, y: 100, width: 300, height: 200 }, 1, 800, 600);
  assert.equal(centered.width, 200);
  assert.equal(centered.height, 200);
  assert.equal(centered.x + centered.width / 2, 250);
});

test("panel boundary detection finds a bordered card and ignores a flat page", () => {
  const width = 400, height = 300;
  const data = new Uint8ClampedArray(width * height * 4).fill(245);
  for (let y = 50; y < 180; y += 1) {
    for (let x = 60; x < 280; x += 1) {
      const offset = (y * width + x) * 4;
      data[offset] = 120; data[offset + 1] = 160; data[offset + 2] = 210; data[offset + 3] = 255;
    }
  }
  const found = detectPanelRect({ width, height, data }, { x: 150, y: 110 }, 1, 1, { x: 0, y: 0, width: 400, height: 300 });
  assert.ok(found);
  assert.ok(Math.abs(found.x - 60) <= 4 && Math.abs(found.y - 50) <= 4);
  assert.ok(Math.abs(found.width - 220) <= 6 && Math.abs(found.height - 130) <= 6);
  const flat = new Uint8ClampedArray(width * height * 4).fill(240);
  assert.equal(detectPanelRect({ width, height, data: flat }, { x: 150, y: 110 }, 1, 1), null);
});

test("hover candidates lead with the window then finer regions by size and end at the monitor", () => {
  const top = { x: 100, y: 80, width: 500, height: 400 };
  const small = { x: 120, y: 100, width: 80, height: 40 };
  const medium = { x: 115, y: 95, width: 200, height: 120 };
  const panel = { x: 110, y: 90, width: 480, height: 380 };
  const list = snapCandidates({ x: 150, y: 120 }, [top], [[medium, small]], panel, { width: 1280, height: 800 });
  assert.deepEqual(list, [top, panel, medium, small, { x: 0, y: 0, width: 1280, height: 800 }]);
  // Fullscreen-only fallback when clicking outside any window.
  assert.deepEqual(snapCandidates({ x: 1200, y: 700 }, [top], [[]], null, { width: 1280, height: 800 }),
    [{ x: 0, y: 0, width: 1280, height: 800 }]);
});

test("last completed region is kept in memory only while it fits the viewport", () => {
  assert.equal(lastRegionFor({ width: 800, height: 600 }), lastRegionFor({ width: 800, height: 600 }));
  rememberLastRegion({ x: 560, y: 20, width: 200, height: 100 }, { width: 1920, height: 1080 });
  assert.deepEqual(lastRegionFor({ width: 800, height: 600 }), { x: 560, y: 20, width: 200, height: 100 });
  assert.equal(lastRegionFor({ width: 400, height: 500 }), null);
});

test("line and polyline expose draggable vertices and number notes follow badges and flip inward", () => {
  const line = { kind: "line", color: "#f00", width: 2, from: { x: 10, y: 10 }, to: { x: 60, y: 50 } };
  assert.deepEqual(nodePoints(line).map((node) => node.key), ["from", "to"]);
  assert.deepEqual(resizeAnnotation(line, "to", 5, -10).to, { x: 65, y: 40 });
  const poly = { kind: "polyline", color: "#0f0", width: 3, points: [{ x: 10, y: 10 }, { x: 30, y: 40 }, { x: 90, y: 20 }] };
  assert.equal(nodePoints(poly).length, 3);
  assert.deepEqual(resizeAnnotation(poly, "p1", -5, 10).points[1], { x: 25, y: 50 });
  assert.equal(hitAnnotation([poly], { x: 20, y: 25 }), 0);

  const note = { kind: "number", color: "#f00", size: 28, at: { x: 10, y: 20 }, value: 1, style: "arabic", label: "Step one" };
  const right = resizeAnnotation(note, "se", 4, 0);
  assert.equal(right.size, note.size + 2);
  assert.equal(hitAnnotation([note], { x: 120, y: note.at.y + 14 }), 0);

  const solid = { kind: "solid", size: 12, color: "#123456", from: { x: 5, y: 5 }, to: { x: 50, y: 30 } };
  assert.deepEqual(patchAnnotation(solid, { solidColor: "#ABCDEF" }).color, "#ABCDEF");
  const calls = [];
  const context = new Proxy({ canvas: { width: 200, height: 100 } }, {
    get: (_, key) => (...args) => { calls.push([key, args]); },
    set: () => true,
  });
  drawAnnotation(context, { ...note }, 1);
  assert.ok(calls.some(([key]) => key === "fillText"), "number label renders label text");
  calls.length = 0;
  const previousPath = globalThis.Path2D;
  globalThis.Path2D = class { rect() {} moveTo() {} arc() {} closePath() {} };
  try {
    drawAnnotation(context, { ...solid }, 1);
  } finally {
    if (previousPath === undefined) delete globalThis.Path2D;
    else globalThis.Path2D = previousPath;
  }
  assert.ok(calls.some(([key]) => key === "fill"), "solid cover fills directly");
});

test("screenshot settings accept crosshair and delay choices and reject invalid delay values", () => {
  assert.equal(DEFAULT_SCREENSHOT_SETTINGS.showCrosshair, true);
  assert.equal(DEFAULT_SCREENSHOT_SETTINGS.captureDelaySeconds, 0);
  assert.equal(normalizeScreenshotSettings({ captureDelaySeconds: 3 }).captureDelaySeconds, 3);
  assert.equal(normalizeScreenshotSettings({ captureDelaySeconds: 10 }).captureDelaySeconds, 10);
  assert.equal(normalizeScreenshotSettings({ captureDelaySeconds: 4 }).captureDelaySeconds, 0);
  assert.equal(normalizeScreenshotSettings({ showCrosshair: false }).showCrosshair, false);
});
