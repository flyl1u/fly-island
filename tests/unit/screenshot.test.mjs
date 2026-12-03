import assert from "node:assert/strict";
import test from "node:test";
import { overlayWindows } from "../../src/features/screenshot/geometry.ts";
import { translateImageLines } from "../../src/features/screenshot/translation.ts";
import { placeTooltip } from "../../src/windows/screenshot/toolbarPlacement.ts";

test("screenshot snap uses the selected monitor's origin and DPI, clips spanning windows", () => {
  const screen = { x: -1920, y: 200, width: 1920, height: 1080 };
  assert.deepEqual(overlayWindows([
    { x: -1800, y: 260, width: 600, height: 300 },
    { x: -100, y: 300, width: 500, height: 300 },
    { x: 0, y: 0, width: 1920, height: 1080 },
  ], screen, 1.5), [
    { x: 80, y: 40, width: 400, height: 200 },
    { x: 1820 / 1.5, y: 100 / 1.5, width: 100 / 1.5, height: 200 },
  ]);
});

const lines = Array.from({ length: 6 }, (_, index) => ({ text: `${index}`, x: index * 5, y: 10, width: 100, height: 20 }));
test("batch length mismatch falls back concurrently and publishes the full batch with positions and errors", async () => {
  let running = 0;
  let max = 0;
  let calls = 0;
  const batches = [];
  await translateImageLines(lines, "custom", {
    batch: async (texts) => {
      calls++;
      assert.deepEqual(texts, lines.map((line) => line.text));
      return ["must never appear"];
    },
    single: async (text) => {
      max = Math.max(max, ++running);
      await new Promise((resolve) => setTimeout(resolve, 2));
      running--;
      if (text === "2") throw new Error("provider unavailable");
      if (text === "3") return " ";
      return `translated ${text}`;
    },
  }, (results) => batches.push(results));
  assert.equal(calls, 1);
  assert.equal(max, 4);
  assert.equal(batches.length, 1);
  const results = batches[0].map(({ result }) => result);
  assert.equal(results.length, 6);
  assert.equal(results[0].translated, "translated 0");
  assert.match(results[2].error, /provider unavailable/);
  assert.equal(results[3].error, "");
  assert.equal(results[5].translated, "translated 5");
  assert.equal(results[5].x, lines[5].x);
});

test("closing the translation window prevents queued work and stale results", async () => {
  let cancelled = false;
  let requested = 0;
  let displayed = 0;
  await translateImageLines(lines.map(line => ({ ...line, text: line.text.repeat(2300) })), "custom", {
    batch: async () => assert.fail("expected singleton batches"),
    single: async () => {
      requested++;
      await new Promise((resolve) => setTimeout(resolve, 1));
      cancelled = true;
      return "stale";
    },
  }, () => displayed++, () => cancelled);
  assert.equal(requested, 4);
  assert.equal(displayed, 0);
});

test("placeTooltip anchors tightly next to corner buttons and flips when near viewport edges", () => {
  // Top-right close button in OCR window: must flip below and hug the button instead of jumping 100px left.
  const closePos = placeTooltip(
    { left: 766, top: 4, right: 796, bottom: 32, width: 30, height: 28 },
    { width: 46, height: 34 },
    { width: 800, height: 600 },
  );
  assert.equal(closePos.side, "below");
  assert.equal(closePos.top, 38);
  assert.equal(closePos.left, 746);

  // Mid-screen toolbar button: prefers above and centers horizontally on the button.
  const toolbarPos = placeTooltip(
    { left: 300, top: 306, right: 330, bottom: 336, width: 30, height: 30 },
    { width: 80, height: 34 },
    { width: 800, height: 600 },
  );
  assert.equal(toolbarPos.side, "above");
  assert.equal(toolbarPos.top, 266);
  assert.equal(toolbarPos.left, 275);

  // Top-left button: clamps to left inset (8px) and flips below.
  const topLeftPos = placeTooltip(
    { left: 4, top: 4, right: 34, bottom: 34, width: 30, height: 30 },
    { width: 90, height: 34 },
    { width: 800, height: 600 },
  );
  assert.equal(topLeftPos.side, "below");
  assert.equal(topLeftPos.left, 8);
  assert.equal(topLeftPos.top, 40);
});

test("twenty screenshot blocks use one request and publish one batch", async () => {
  const screenshot = Array.from({ length: 20 }, (_, index) => ({ text: `Block ${index}`, x: index * 10 }));
  let calls = 0;
  const updates = [];
  await translateImageLines(screenshot, "custom", {
    batch: async (texts) => {
      calls++;
      return texts.map((text) => `Translated ${text}`);
    },
    single: async () => assert.fail("unexpected fallback"),
  }, (results) => updates.push(results));
  assert.equal(calls, 1);
  assert.equal(updates.length, 1);
  assert.deepEqual(updates[0], screenshot.map((line, index) => ({
    index, result: { ...line, translated: `Translated ${line.text}`, error: null },
  })));
});

test("a missing marker retries only its batch; a valid batch displays without waiting", async () => {
  const screenshot = Array.from({ length: 34 }, (_, index) => ({ text: String(index) }));
  const retried = [];
  const updates = [];
  await translateImageLines(screenshot, "google", {
    batch: async (texts) => texts[0] === "0" ? null : texts,
    single: async (text) => { retried.push(text); return text; },
  }, (results) => updates.push(results.map(({ index }) => index)));
  assert.deepEqual(retried, screenshot.slice(0, 32).map(({ text }) => text));
  assert.deepEqual(updates, [[32, 33], screenshot.slice(0, 32).map((_, index) => index)]);
});
