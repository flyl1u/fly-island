import assert from "node:assert/strict";
import test from "node:test";
import { createRolloverClock, shouldRollover } from "../../src/features/todos/rollover.ts";
import { splitDueTodos } from "../../src/features/todos/schedule.ts";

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

test("an invalid day cannot authorize archiving or a date rewrite", () => {
  for (const invalid of ["", "2026-1-1", "2026-02-29", "2026-04-31", "2026-00-01", "bad"]) {
    assert.equal(shouldRollover(invalid, "2026-12-29"), false);
    assert.equal(shouldRollover("2025-01-01", invalid), false);
  }
});

const day = 86_400_000;
const start = new Date(2026, 11, 29, 12).getTime();

test("rollback, correction and an abrupt future jump leave the archive and scheduled dates alone", () => {
  const sample = createRolloverClock();
  let current = "2026-12-29";
  let plans = [{ date: "2026-12-30", id: "tomorrow" }, { date: "2027-01-10", id: "later" }];
  const archives = new Map([["2026-12-28", "original"]]);
  function tick(wall, elapsed) {
    const { nextDate } = sample(current, start + wall, elapsed);
    if (!nextDate) return;
    archives.set(current, "today");
    current = nextDate;
    plans = splitDueTodos(plans, current).later;
  }
  tick(0, 0);
  tick(-day, 30_000);
  tick(60_000, 60_000);
  tick(31 * day, 90_000);
  tick(31 * day + 30_000, 120_000);
  tick(150_000, 150_000);
  assert.equal(current, "2026-12-29");
  assert.deepEqual([...archives], [["2026-12-28", "original"]]);
  assert.equal(plans.length, 2);
  tick(day, day);
  assert.equal(current, "2026-12-30");
  assert.deepEqual(plans.map(item => item.id), ["later"]);
});

test("offline startup, real elapsed days and catching up with an ahead notebook", () => {
  const sample = createRolloverClock();
  assert.equal(sample("2026-11-19", start, 50).nextDate, "2026-12-29");
  assert.equal(sample("2026-12-29", start + 3 * day, 3 * day + 50).nextDate, "2027-01-01");
  const ahead = createRolloverClock();
  assert.equal(ahead("2026-12-30", start, 0).nextDate, null);
  assert.deepEqual(ahead("2026-12-30", start + day, day), { nextDate: null, restored: true });
  assert.deepEqual(ahead("2026-12-30", start + day + 30_000, day + 30_000), { nextDate: null, restored: false });
});

test("a short clock correction across midnight does not postpone the new day", () => {
  const sample = createRolloverClock();
  const midnight = new Date(2026, 11, 30).getTime();
  sample("2026-12-29", midnight - 120_000, 0);
  assert.equal(sample("2026-12-29", midnight + 90_000, 30_000).nextDate, "2026-12-30");
  assert.equal(sample("2026-12-30", midnight + day + 90_000, day + 30_000).nextDate, "2026-12-31");
});

test("a suspended monotonic clock can recover after the two clocks resume advancing together", () => {
  for (const [gap, active] of [[16 * 3_600_000, 30_000], [3 * day, 0], [3 * day, 12_000]]) {
    const sample = createRolloverClock();
    sample("2026-12-29", start, 0);
    const wake = start + gap;
    const expected = gap === 3 * day ? "2027-01-01" : "2026-12-30";
    assert.equal(sample("2026-12-29", wake, active).nextDate, null);
    assert.equal(sample("2026-12-29", wake + 30_000, active + 30_000).nextDate, null);
    assert.equal(sample("2026-12-29", wake + 60_000, active + 60_000).nextDate, expected);
    assert.equal(sample(expected, wake + 90_000, active + 90_000).nextDate, null);
  }
});

test("a moving or corrected clock cannot confirm an earlier jump", () => {
  const sample = createRolloverClock();
  sample("2026-12-29", start, 0);
  for (let i = 1; i <= 6; i++) {
    assert.equal(sample("2026-12-29", start + i * day, i * 30_000).nextDate, null);
  }
  assert.equal(sample("2026-12-29", start + 210_000, 210_000).nextDate, null);
  assert.equal(sample("2026-12-29", start + day, day).nextDate, "2026-12-30");
});

test("a large forward step during active polling stays untrusted even when it persists", () => {
  const sample = createRolloverClock();
  sample("2026-12-29", start, 0);
  for (const elapsed of [30_000, 60_000, 90_000, 600_000]) {
    assert.equal(sample("2026-12-29", start + 31 * day + elapsed, elapsed).nextDate, null);
  }
  assert.equal(sample("2026-12-29", start + day, day).nextDate, "2026-12-30");
});
