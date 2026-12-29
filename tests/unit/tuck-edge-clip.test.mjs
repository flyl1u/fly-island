import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync(
  new URL("../../src/windows/island/IslandTuckStyle.css", import.meta.url),
  "utf8",
);
const topEdgeCss = readFileSync(
  new URL("../../src/windows/island/IslandTopEdge.css", import.meta.url),
  "utf8",
);
const glassCss = readFileSync(
  new URL("../../src/windows/island/IslandGlass.css", import.meta.url),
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

test("shouldered tucked-edge liquid glass switches tint immediately and keeps rounded corners", () => {
  assert.match(
    glassCss,
    /\.island--material-liquidGlass\.island--tuck-edge\s*\{[\s\S]*?--glass-tint-color:\s*var\(--glass-backdrop-tint-color\);/,
  );
  const materialBase = topEdgeCss.match(/&\s*\.island__material\s*\{([\s\S]*?)\n\s*\}/)?.[1] ?? "";
  assert.doesNotMatch(materialBase, /transition:/, "base shouldered material must not delay edge tuck/reopen tint swaps");
  const lineBlock = topEdgeCss.match(/&\.island--tuck-line \.island__material,\s*&\.island--untuck-line \.island__material\s*\{([\s\S]*?)\n\s*\}/)?.[1] ?? "";
  assert.match(lineBlock, /transition:[\s\S]*?background-color var\(--island-tuck-in-duration\) ease/);
  const edgeBlock = topEdgeCss.match(/&\.island--tuck-edge \.island__material\s*\{([\s\S]*?)\n\s*\}/)?.[1] ?? "";
  assert.match(edgeBlock, /inset:\s*0;/);
  assert.match(edgeBlock, /border-radius:\s*inherit;/);
  assert.match(edgeBlock, /overflow:\s*clip;/);
  assert.match(topEdgeCss, /\.island--shoulders:is\(\.island--tuck-line,\s*\.island--untuck-line\)\s*\.island__material\s*\{/);
});
