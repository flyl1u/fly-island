import assert from "node:assert/strict";
import test from "node:test";
import { isPlayModeAvailable, playModeChange, playModeOf } from "../../src/features/media/playMode.ts";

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
  assert.equal(available("track", true, { canShuffle: false, canRepeat: true }), false);
});

test("in order is shuffle off and repeat off; without repeat the repeat mode is left alone", () => {
  assert.deepEqual(playModeChange({ ...both, shuffleActive: true, repeatMode: "list" }, "order"), { shuffle: false, repeat: "none" });
  assert.deepEqual(playModeChange({ canShuffle: true, canRepeat: false, shuffleActive: false, repeatMode: "track" }, "shuffle"),
    { shuffle: true });
});

test("only changed, available fields are sent and unknown values can be set", () => {
  const change = (shuffleActive, repeatMode, mode, caps = both) =>
    playModeChange({ ...caps, shuffleActive, repeatMode }, mode);
  assert.deepEqual(change(false, "none", "list"), { repeat: "list" });
  assert.deepEqual(change(false, "list", "track"), { repeat: "track" });
  assert.deepEqual(change(false, "track", "shuffle"), { shuffle: true });
  assert.deepEqual(change(true, "list", "list"), { shuffle: false, repeat: "list" });
  assert.deepEqual(change(true, "track", "list"), { shuffle: false, repeat: "list" });
  assert.deepEqual(change(true, "list", "order"), { shuffle: false, repeat: "none" });
  assert.deepEqual(change(false, "none", "shuffle", { canShuffle: true, canRepeat: false }), { shuffle: true });
  assert.deepEqual(change(true, "list", "list", { canShuffle: true, canRepeat: false }), { shuffle: false });
  assert.deepEqual(change(null, "unknown", "track"), { shuffle: false, repeat: "track" });
  assert.deepEqual(change(null, "unknown", "order"), { shuffle: false, repeat: "none" });
  assert.deepEqual(change(true, "none", "list", { canShuffle: false, canRepeat: true }), {});
});
