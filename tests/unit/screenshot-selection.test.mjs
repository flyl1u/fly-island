import assert from "node:assert/strict";
import test from "node:test";
import {
  colorAt, ensureMinimum, formatColor, isFullScreen, moveSelection, rectFromPoints, resizeSelection,
} from "../../src/features/screenshot/selection.ts";

const origin = { x: 100, y: 100, width: 200, height: 100 };

test("edges resize a single axis", () => {
  assert.deepEqual(resizeSelection(origin, "e", 50, 30, 1920, 1080), { x: 100, y: 100, width: 250, height: 100 });
  assert.deepEqual(resizeSelection(origin, "n", 40, -20, 1920, 1080), { x: 100, y: 80, width: 200, height: 120 });
});

test("dragging a corner past the opposite corner flips the selection", () => {
  // B (the north-east corner) dragged to the lower-left of A (the fixed south-west corner).
  assert.deepEqual(resizeSelection(origin, "ne", -260, 150, 1920, 1080), { x: 40, y: 200, width: 60, height: 50 });
  assert.deepEqual(resizeSelection(origin, "w", 260, 0, 1920, 1080), { x: 300, y: 100, width: 60, height: 100 });
});

test("resizing and creating stay inside the screen", () => {
  assert.deepEqual(resizeSelection(origin, "se", 5000, 5000, 1920, 1080), { x: 100, y: 100, width: 1820, height: 980 });
  assert.deepEqual(rectFromPoints({ x: 50, y: 60 }, { x: -20, y: 2000 }, 1920, 1080), { x: 0, y: 60, width: 50, height: 1020 });
});

test("moving clamps to the screen and keeps size", () => {
  assert.deepEqual(moveSelection(origin, -500, 2000, 1920, 1080), { x: 0, y: 980, width: 200, height: 100 });
});

test("a collapsed selection is restored to the minimum size", () => {
  assert.deepEqual(ensureMinimum({ x: 1918, y: 10, width: 0, height: 0 }, 4, 1920, 1080), { x: 1916, y: 10, width: 4, height: 4 });
});

test("full-screen detection tolerates sub-pixel edges", () => {
  assert.equal(isFullScreen({ x: 0.5, y: 0, width: 1919.5, height: 1080 }, 1920, 1080), true);
  assert.equal(isFullScreen(origin, 1920, 1080), false);
});

test("color under the cursor is read from RGBA and formatted", () => {
  const data = new Uint8ClampedArray([1, 2, 3, 255, 26, 173, 25, 255]);
  assert.deepEqual(colorAt(data, 2, 1, 1.7, 0.2), [26, 173, 25]);
  assert.deepEqual(colorAt(data, 2, 1, 9, 9), [26, 173, 25]);
  assert.equal(formatColor([26, 173, 25], "hex"), "#1AAD19");
  assert.equal(formatColor([26, 173, 25], "rgb"), "26, 173, 25");
});
