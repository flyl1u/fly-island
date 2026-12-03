import assert from "node:assert/strict";
import test from "node:test";
import { createTrailingThrottle, VOLUME_THROTTLE_MS } from "../../src/features/media/volumeThrottle.ts";

function fakeClock() {
  let time = 0;
  let nextId = 1;
  const timers = new Map();
  const clock = {
    now: () => time,
    setTimeout: (callback, delayMs) => {
      const id = nextId++;
      timers.set(id, { callback, at: time + delayMs });
      return id;
    },
    clearTimeout: (id) => {
      timers.delete(id);
    },
  };
  const advance = (ms) => {
    const target = time + ms;
    while (true) {
      let earliestId = null;
      let earliestAt = Infinity;
      for (const [id, entry] of timers) {
        if (entry.at <= target && entry.at < earliestAt) {
          earliestAt = entry.at;
          earliestId = id;
        }
      }
      if (earliestId === null) break;
      const entry = timers.get(earliestId);
      timers.delete(earliestId);
      time = entry.at;
      entry.callback();
    }
    time = target;
  };
  return { clock, advance };
}

test("sends leading call immediately, throttles bursts to 60ms, and delivers the final trailing value", () => {
  const { clock, advance } = fakeClock();
  const sent = [];
  const throttle = createTrailingThrottle((value) => sent.push({ value, at: clock.now() }), VOLUME_THROTTLE_MS, clock);

  throttle.call(0.55);
  assert.deepEqual(sent, [{ value: 0.55, at: 0 }]);

  advance(15);
  throttle.call(0.6);
  advance(15);
  throttle.call(0.65);
  advance(15);
  throttle.call(0.7);
  // Still inside the 60ms window: no second command yet.
  assert.equal(sent.length, 1);

  advance(15);
  // At t=60ms, the latest trailing value (0.7) is sent.
  assert.deepEqual(sent, [
    { value: 0.55, at: 0 },
    { value: 0.7, at: 60 },
  ]);

  // Burst right after trailing emission waits another 60ms.
  advance(10);
  throttle.call(0.75);
  assert.equal(sent.length, 2);
  advance(50);
  assert.deepEqual(sent[2], { value: 0.75, at: 120 });

  // After >= 60ms idle, next call fires immediately again.
  advance(60);
  throttle.call(0.8);
  assert.deepEqual(sent[3], { value: 0.8, at: 180 });
});

test("cancel drops pending trailing call and flush sends it immediately", () => {
  const { clock, advance } = fakeClock();
  const sent = [];
  const throttle = createTrailingThrottle((value) => sent.push(value), 60, clock);

  throttle.call(0.2);
  advance(10);
  throttle.call(0.3);
  throttle.cancel();
  advance(100);
  assert.deepEqual(sent, [0.2]);

  throttle.call(0.4);
  advance(10);
  throttle.call(0.5);
  throttle.flush();
  assert.deepEqual(sent, [0.2, 0.4, 0.5]);
});
