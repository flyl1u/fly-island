import assert from "node:assert/strict";
import test from "node:test";
import { barcodeMarks } from "../../src/features/screenshot/barcodeMarks.ts";

test("barcode hit centers map from crop pixels into overlay coordinates and validate scale", () => {
  const hits = [{ text: "https://example.com", format: "QR Code", centerX: 200, centerY: 100, width: 80, height: 80 }];
  const marks = barcodeMarks(hits, 2, 4, { x: 50, y: 30, width: 400, height: 300 });
  assert.equal(marks.length, 1);
  assert.deepEqual({ x: marks[0].x, y: marks[0].y, text: marks[0].text }, { x: 150, y: 55, text: "https://example.com" });
  assert.deepEqual(barcodeMarks(hits, 0, 1, { x: 0, y: 0, width: 1, height: 1 }), []);
});