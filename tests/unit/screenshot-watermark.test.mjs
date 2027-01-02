import assert from "node:assert/strict";
import test from "node:test";
import { drawWatermark, formatWatermarkTime, watermarkCaption, watermarkPlacements } from "../../src/features/screenshot/watermark.ts";
import { DEFAULT_SCREENSHOT_SETTINGS, normalizeScreenshotSettings } from "../../src/features/screenshot/storage.ts";

function fakeContext() {
  const calls = [];
  const context = {
    calls,
    font: "", textBaseline: "", lineWidth: 0, lineJoin: "", strokeStyle: "", fillStyle: "", globalAlpha: 1,
    save: () => calls.push(["save"]),
    restore: () => calls.push(["restore"]),
    measureText: (text) => ({ width: String(text).length * 8 }),
    strokeText: (...args) => calls.push(["strokeText", ...args]),
    fillText: (...args) => calls.push(["fillText", ...args]),
    drawImage: (...args) => calls.push(["drawImage", ...args]),
  };
  return context;
}

test("watermark captions use local time or configured text and skip image captions", () => {
  const date = new Date(2027, 0, 2, 3, 4);
  assert.equal(formatWatermarkTime(date), "2027-01-02 03:04");
  assert.equal(watermarkCaption({ watermarkType: "time", watermarkText: "ignored" }, date), "2027-01-02 03:04");
  assert.equal(watermarkCaption({ watermarkType: "text", watermarkText: "  内部资料  " }, date), "内部资料");
  assert.equal(watermarkCaption({ watermarkType: "text", watermarkText: "   " }, date), "Fly Island");
  assert.equal(watermarkCaption({ watermarkType: "image", watermarkText: "ignored" }, date), "");
});

test("watermark placements put a corner marker bottom-right and tile across the output", () => {
  const corner = watermarkPlacements(1000, 500, "corner", 80, 20);
  assert.deepEqual(corner, [{ x: 910, y: 470 }]);
  const tiled = watermarkPlacements(1000, 500, "tile", 80, 20);
  assert.ok(tiled.length > 4 && tiled.length <= 200);
  assert.ok(tiled.every((spot) => spot.x >= 0 && spot.y >= 0 && spot.y <= 480));
  assert.ok(tiled.some((spot) => spot.y > 100));
});

test("drawWatermark respects enabled flag, view offsets and image mode", () => {
  const disabled = { ...DEFAULT_SCREENSHOT_SETTINGS, watermarkEnabled: false };
  const disabledCtx = fakeContext();
  drawWatermark(disabledCtx, 200, 100, disabled);
  assert.equal(disabledCtx.calls.length, 0);

  const settings = { ...DEFAULT_SCREENSHOT_SETTINGS, watermarkEnabled: true, watermarkType: "text", watermarkText: "Draft", watermarkMode: "corner" };
  const ctx = fakeContext();
  drawWatermark(ctx, 400, 200, settings, { view: { offsetX: 100, offsetY: 50, fullWidth: 400, fullHeight: 200 }, now: new Date(2027, 0, 2, 3, 4) });
  const drawn = ctx.calls.filter(([name]) => name === "fillText");
  assert.equal(drawn.length, 1);
  assert.equal(drawn[0][1], "Draft");
  assert.ok(drawn[0][2] > 0 && drawn[0][3] > 0);

  const image = { image: { fake: true }, width: 100, height: 50 };
  const imageCtx = fakeContext();
  drawWatermark(imageCtx, 400, 200, { ...settings, watermarkType: "image", watermarkMode: "corner" }, { image });
  assert.equal(imageCtx.calls.filter(([name]) => name === "drawImage").length, 1);
  const missingCtx = fakeContext();
  drawWatermark(missingCtx, 400, 200, { ...settings, watermarkType: "image" }, { image: null });
  assert.equal(missingCtx.calls.filter(([name]) => name === "drawImage").length, 0);
});

test("watermark settings normalize invalid types, modes, text and image paths", () => {
  assert.equal(DEFAULT_SCREENSHOT_SETTINGS.watermarkEnabled, false);
  assert.equal(DEFAULT_SCREENSHOT_SETTINGS.watermarkType, "time");
  assert.equal(DEFAULT_SCREENSHOT_SETTINGS.watermarkMode, "corner");
  assert.equal(DEFAULT_SCREENSHOT_SETTINGS.watermarkText, "Fly Island");
  assert.equal(DEFAULT_SCREENSHOT_SETTINGS.watermarkImagePath, null);
  const custom = normalizeScreenshotSettings({
    watermarkEnabled: true, watermarkType: "image", watermarkMode: "tile",
    watermarkText: "  Company  ", watermarkImagePath: "C:/logo.png",
  });
  assert.equal(custom.watermarkEnabled, true);
  assert.equal(custom.watermarkType, "image");
  assert.equal(custom.watermarkMode, "tile");
  assert.equal(custom.watermarkText, "Company");
  assert.equal(custom.watermarkImagePath, "C:/logo.png");
  const invalid = normalizeScreenshotSettings({
    watermarkEnabled: "yes", watermarkType: "bogus", watermarkMode: "bogus",
    watermarkText: "   ", watermarkImagePath: "",
  });
  assert.equal(invalid.watermarkEnabled, false);
  assert.equal(invalid.watermarkType, "time");
  assert.equal(invalid.watermarkMode, "corner");
  assert.equal(invalid.watermarkText, "Fly Island");
  assert.equal(invalid.watermarkImagePath, null);
  assert.equal(normalizeScreenshotSettings({ watermarkImagePath: "x".repeat(5000) }).watermarkImagePath, null);
});
