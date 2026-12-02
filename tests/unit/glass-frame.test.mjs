import assert from "node:assert/strict";
import test from "node:test";
import { glassFramePlacement, parseGlassFrame } from "../../src/windows/island/glassFrame.ts";
import { clipboardItemKind, matchesKind } from "../../src/features/clipboard/kind.ts";

test("a live backdrop frame carries its place on the window and its RGBA pixels", () => {
  const bytes = new Uint8Array(24 + 2 * 1 * 4);
  const view = new DataView(bytes.buffer);
  [-20, 0, 1180, 460].forEach((value, index) => view.setInt32(index * 4, value, true));
  view.setUint32(16, 2, true);
  view.setUint32(20, 1, true);
  bytes.set([1, 2, 3, 255, 4, 5, 6, 255], 24);
  const frame = parseGlassFrame(bytes.buffer);
  assert.equal(frame.width, 2);
  assert.deepEqual([...frame.pixels], [1, 2, 3, 255, 4, 5, 6, 255]);
  assert.deepEqual(glassFramePlacement(frame, 1.5), {
    "--glass-frame-x": "-13.33px",
    "--glass-frame-y": "0px",
    "--glass-frame-width": "800px",
    "--glass-frame-height": "306.67px",
  });
  // A small message comes as a plain array of bytes.
  assert.equal(parseGlassFrame([...bytes]).height, 1);
});

test("an empty or short message means no frame: the capture paused", () => {
  assert.equal(parseGlassFrame(new ArrayBuffer(0)), null);
  assert.equal(parseGlassFrame([]), null);
  const header = new Uint8Array(24);
  new DataView(header.buffer).setUint32(16, 4, true);
  new DataView(header.buffer).setUint32(20, 4, true);
  assert.equal(parseGlassFrame(header.buffer), null);
});

test("clipboard rows are text, image or files, and the type filter matches them", () => {
  assert.equal(clipboardItemKind({ kind: "text" }), "text");
  assert.equal(clipboardItemKind({ kind: "text", files: [] }), "text");
  assert.equal(clipboardItemKind({ kind: "text", files: ["C:/a.txt"] }), "file");
  assert.equal(clipboardItemKind({ kind: "image" }), "image");
  assert.equal(clipboardItemKind({ kind: "image", files: ["C:/a.png"] }), "image");
  assert.equal(matchesKind({ kind: "image", files: ["C:/a.png"] }, "image"), true);
  assert.equal(matchesKind({ kind: "image", files: ["C:/a.png"] }, "file"), false);
  assert.equal(matchesKind({ kind: "image" }, "any"), true);
  assert.equal(matchesKind({ kind: "image" }, "text"), false);
});

test("the backdrop brightness follows what is behind the island, weighted to its bright parts", async () => {
  const { backdropLuma } = await import("../../src/windows/island/glassFrame.ts");
  const frame = (fill) => ({ left: 0, top: 0, right: 40, bottom: 40, width: 40, height: 40,
    pixels: Uint8ClampedArray.from({ length: 40 * 40 * 4 }, (_, index) => fill(Math.floor(index / 4) % 40, index % 4)) });
  assert.equal(backdropLuma(frame(() => 0)), 0);
  assert.equal(backdropLuma(frame(() => 255)), 1);
  // Half white, half black: brighter than the plain average, since text must read over the white.
  assert.ok(backdropLuma(frame((x) => (x < 20 ? 255 : 0))) > 0.5);
});

test("glass fallback tint blocks sharp desktop at 100% opacity while live backdrop keeps glass clarity", async () => {
  const { glassTintAlpha, glassBackdropTintAlpha } = await import("../../src/features/appearance/settings.ts");
  const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} !== ${expected}`);

  // Without live blurred backdrop: 100% opacity stays nearly opaque for both materials at all strengths.
  for (const strength of [0, 72, 100]) {
    const liquid100 = glassTintAlpha("liquidGlass", strength, 100);
    const frosted100 = glassTintAlpha("frostedGlass", strength, 100);
    assert.ok(liquid100 >= 0.95 && liquid100 <= 1, `liquid fallback at 100% / ${strength}: ${liquid100}`);
    assert.ok(frosted100 >= 0.97 && frosted100 <= 1, `frosted fallback at 100% / ${strength}: ${frosted100}`);
    assert.ok(frosted100 > liquid100);
    near(glassTintAlpha("liquidGlass", strength, 50), liquid100 * 0.5);
    near(glassTintAlpha("frostedGlass", strength, 50), frosted100 * 0.5);
  }
  near(glassTintAlpha("liquidGlass", 0, 100), 0.98);
  near(glassTintAlpha("liquidGlass", 72, 100), 0.9656);
  near(glassTintAlpha("liquidGlass", 100, 100), 0.96);
  near(glassTintAlpha("frostedGlass", 0, 100), 0.99);
  near(glassTintAlpha("frostedGlass", 72, 100), 0.9828);
  near(glassTintAlpha("frostedGlass", 100, 100), 0.98);

  // With live blurred backdrop: preserves glass look at 100% opacity and scales linearly with opacity.
  for (const strength of [0, 72, 100]) {
    const liquid100 = glassBackdropTintAlpha("liquidGlass", strength, 100);
    const frosted100 = glassBackdropTintAlpha("frostedGlass", strength, 100);
    assert.ok(frosted100 > liquid100);
    assert.ok(liquid100 < glassTintAlpha("liquidGlass", strength, 100));
    assert.ok(frosted100 < glassTintAlpha("frostedGlass", strength, 100));
    near(glassBackdropTintAlpha("liquidGlass", strength, 50), liquid100 * 0.5);
    near(glassBackdropTintAlpha("frostedGlass", strength, 50), frosted100 * 0.5);
  }
  near(glassBackdropTintAlpha("liquidGlass", 0, 100), 0.6);
  near(glassBackdropTintAlpha("liquidGlass", 72, 100), 0.204);
  near(glassBackdropTintAlpha("liquidGlass", 100, 100), 0.05);
  near(glassBackdropTintAlpha("frostedGlass", 0, 100), 0.85);
  near(glassBackdropTintAlpha("frostedGlass", 72, 100), 0.49);
  near(glassBackdropTintAlpha("frostedGlass", 100, 100), 0.35);
});
