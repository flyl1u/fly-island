import assert from "node:assert/strict";
import test from "node:test";
import { shouldRollover } from "../../src/features/todos/rollover.ts";

test("a later local date rolls over, across month and year boundaries", () => {
  assert.equal(shouldRollover("2026-11-19", "2026-11-20"), true);
  assert.equal(shouldRollover("2026-11-30", "2026-12-01"), true);
  assert.equal(shouldRollover("2026-12-31", "2027-01-01"), true);
});

test("the same date does not roll over", () => {
  assert.equal(shouldRollover("2026-11-19", "2026-11-19"), false);
});

test("an earlier local date (clock or timezone moved back) does not roll over", () => {
  assert.equal(shouldRollover("2026-11-19", "2026-11-18"), false);
  assert.equal(shouldRollover("2026-12-01", "2026-11-30"), false);
  assert.equal(shouldRollover("2027-01-01", "2026-12-31"), false);
  assert.equal(shouldRollover("2026-11-19", "2026-09-01"), false);
  assert.equal(shouldRollover("2026-11-19", "2025-11-19"), false);
});
