import assert from "node:assert/strict";
import test from "node:test";
import { buildTable } from "../../src/features/screenshot/ocrTable.ts";

test("table reconstruction yields TSV and escaped HTML that preserves leading zeros", () => {
  const lines = [
    { text: "编号", x: 10, y: 10, width: 40, height: 16 },
    { text: "名称", x: 110, y: 10, width: 40, height: 16 },
    { text: "00123", x: 10, y: 40, width: 60, height: 16 },
    { text: "A<B", x: 110, y: 40, width: 50, height: 16 },
    { text: "00456", x: 10, y: 70, width: 60, height: 16 },
    { text: "合计", x: 110, y: 70, width: 50, height: 16 },
  ];
  const table = buildTable(lines);
  assert.ok(table);
  assert.deepEqual(table.rows[1], ["00123", "A<B"]);
  assert.equal(table.tsv.split("\n")[1], "00123\tA<B");
  assert.ok(table.html.includes("mso-number-format:'\\@'"));
  assert.ok(table.html.includes("A&lt;B"));
  assert.equal(buildTable(lines.filter((line) => line.x === 10)), null);
  assert.equal(buildTable(lines.slice(0, 3)), null);
});