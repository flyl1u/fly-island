import assert from "node:assert/strict";
import test from "node:test";
import { createTranslationBatches, translateImageLines } from "../../src/features/screenshot/translation.ts";

test("long-image translation batches natural lines, bounds requests and preserves their order", () => {
  const lines = Array.from({ length: 200 }, (_, index) => `Line ${index}: 一段中文与 English 文字。`);
  const batches = createTranslationBatches(lines, "custom");
  assert.ok(batches.length < 10);
  assert.ok(batches.every(batch => batch.reduce((size, item) => size + item.text.length + 24, 0) <= 2400));
  assert.deepEqual(batches.flatMap(batch => batch.map(item => item.text)), lines);
  assert.deepEqual(createTranslationBatches([], "custom"), []);
});

test("MyMemory splits by UTF-8 bytes and reassembles a long row even when batches finish out of order", async () => {
  const text = "日🙂本語 is a test.\n".repeat(80).trim();
  const other = "Second row";
  const rows = [{ text }, { text: other }];
  const batches = createTranslationBatches([text, other], "mymemory");
  assert.ok(batches.length > 2);
  assert.ok(batches.every(batch => batch.reduce((size, item) => size + Buffer.byteLength(item.text) + 24, 0) <= 480));
  assert.equal(batches.flat().filter(item => item.line === 0).map(item => item.text + item.separator).join(""), text);
  const updates = [];
  let release;
  const pending = translateImageLines(rows, "mymemory", {
    batch: async (texts) => texts,
    single: async (value) => {
      if (!release) await new Promise((resolve) => { release = resolve; });
      return value;
    },
  }, (batch) => updates.push(...batch));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(updates.map(({ index }) => index), [1]);
  release();
  await pending;
  assert.deepEqual(updates.map(({ index, result }) => [index, result.translated]), [[1, other], [0, text]]);
});
