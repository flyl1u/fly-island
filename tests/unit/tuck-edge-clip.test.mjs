import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync(
  new URL("../../src/windows/island/IslandTuckStyle.css", import.meta.url),
  "utf8",
);

test("the tucked edge keeps the bottom rim available for its rounded corners", () => {
  const block = css.match(/\.island\.island--tuck-edge\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
  const clip = block.match(/clip-path:\s*([^;]+);/)?.[1] ?? "";
  assert.ok(clip, "the tucked edge must keep its off-screen clip");
  assert.doesNotMatch(clip, /-\s*32px/, "do not clip the bottom of the visible edge");
  assert.match(clip, /calc\(100% - var\(--island-tuck-edge-height, 10px\)\)/, "keep clipping the window off-screen");
});

test("the tucked edge keeps its corner inside the visible rim and softens the stair steps", () => {
  const block = css.match(/\.island\.island--tuck-edge\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
  assert.match(block, /--island-tuck-corner-radius:\s*min\(var\(--island-shape-radius-collapsed\), var\(--island-tuck-edge-height, 10px\)\)/);
  assert.match(block, /border-bottom-left-radius:\s*var\(--island-tuck-corner-radius\)/);
  assert.match(block, /border-bottom-right-radius:\s*var\(--island-tuck-corner-radius\)/);
  assert.match(block, /filter:\s*blur\(0\.4px\)/);
});
