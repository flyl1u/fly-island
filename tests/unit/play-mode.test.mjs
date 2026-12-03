import assert from "node:assert/strict";
import test from "node:test";
import { isPlayModeAvailable, playModeOf, playModeSteps, playModeTarget } from "../../src/features/media/playMode.ts";

const both = { canShuffle: true, canRepeat: true };

test("the shown mode: shuffle wins, then repeat one, repeat all, otherwise in order", () => {
  assert.equal(playModeOf({ ...both, shuffleActive: true, repeatMode: "track" }), "shuffle");
  assert.equal(playModeOf({ ...both, shuffleActive: false, repeatMode: "track" }), "track");
  assert.equal(playModeOf({ ...both, shuffleActive: false, repeatMode: "list" }), "list");
  assert.equal(playModeOf({ ...both, shuffleActive: null, repeatMode: "unknown" }), "order");
});

test("a mode is offered when the player can reach it", () => {
  const available = (mode, shuffleActive, caps) => isPlayModeAvailable({ ...caps, shuffleActive, repeatMode: "none" }, mode);
  assert.equal(available("list", false, both), true);
  assert.equal(available("track", false, { canShuffle: true, canRepeat: false }), false);
  assert.equal(available("shuffle", false, { canShuffle: false, canRepeat: true }), false);
  assert.equal(available("order", true, { canShuffle: true, canRepeat: false }), true);
  assert.equal(available("order", false, { canShuffle: true, canRepeat: false }), false);
});

test("in order is shuffle off and repeat off; without repeat the repeat mode is left alone", () => {
  assert.deepEqual(playModeTarget("order", { ...both, shuffleActive: true, repeatMode: "list" }), { shuffleActive: false, repeatMode: "none" });
  assert.deepEqual(playModeTarget("shuffle", { canShuffle: true, canRepeat: false, shuffleActive: false, repeatMode: "track" }),
    { shuffleActive: true, repeatMode: "track" });
});

test("steps use the shuffle toggle and the none → list → one repeat cycle", () => {
  const steps = (shuffleActive, repeatMode, mode, caps = both) => {
    const { toggleShuffle, repeatSteps } = playModeSteps({ ...caps, shuffleActive, repeatMode }, mode);
    return [toggleShuffle, repeatSteps];
  };
  assert.deepEqual(steps(false, "none", "list"), [false, 1]);
  assert.deepEqual(steps(false, "list", "track"), [false, 1]);
  assert.deepEqual(steps(false, "track", "shuffle"), [true, 2]);
  assert.deepEqual(steps(true, "list", "list"), [true, 0]);
  assert.deepEqual(steps(true, "track", "list"), [true, 2]);
  assert.deepEqual(steps(true, "list", "order"), [true, 2]);
  assert.deepEqual(steps(false, "none", "shuffle", { canShuffle: true, canRepeat: false }), [true, 0]);
  assert.deepEqual(playModeSteps({ ...both, shuffleActive: false, repeatMode: "track" }, "shuffle").target,
    { shuffleActive: true, repeatMode: "list" });
});
