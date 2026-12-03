import assert from "node:assert/strict";
import test from "node:test";
import {
  applyVolumeWheel,
  IDLE_VOLUME_WHEEL,
  normalizeVolume,
  WHEEL_DELTA_LINE,
  WHEEL_DELTA_PAGE,
  WHEEL_DELTA_PIXEL,
} from "../../src/features/media/volumeWheel.ts";

test("mouse notch (|deltaY| >= 50px) steps by 2% up or down", () => {
  const up = applyVolumeWheel(IDLE_VOLUME_WHEEL, 0.5, { deltaY: -100, deltaMode: WHEEL_DELTA_PIXEL });
  assert.equal(up.handled, true);
  assert.equal(up.steps, 1);
  assert.equal(up.volume, 0.52);
  assert.equal(up.changed, true);

  const down = applyVolumeWheel(IDLE_VOLUME_WHEEL, 0.5, { deltaY: 50, deltaMode: WHEEL_DELTA_PIXEL });
  assert.equal(down.handled, true);
  assert.equal(down.steps, -1);
  assert.equal(down.volume, 0.48);
  assert.equal(down.changed, true);
});

test("DOM_DELTA_LINE converts at 16px per line and DOM_DELTA_PAGE steps one notch", () => {
  // 4 lines * 16px = 64px (>= 50px notch)
  const lineNotch = applyVolumeWheel(IDLE_VOLUME_WHEEL, 0.4, { deltaY: -4, deltaMode: WHEEL_DELTA_LINE });
  assert.equal(lineNotch.steps, 1);
  assert.equal(lineNotch.volume, 0.42);

  // 2 lines * 16px = 32px (< 50px, accumulates toward 100px)
  let state = IDLE_VOLUME_WHEEL;
  let r = applyVolumeWheel(state, 0.4, { deltaY: -2, deltaMode: WHEEL_DELTA_LINE });
  assert.equal(r.steps, 0);
  state = r.state;
  r = applyVolumeWheel(state, 0.4, { deltaY: -2, deltaMode: WHEEL_DELTA_LINE });
  assert.equal(r.steps, 0);
  state = r.state;
  r = applyVolumeWheel(state, 0.4, { deltaY: -2, deltaMode: WHEEL_DELTA_LINE });
  assert.equal(r.steps, 0); // 96px < 100px
  state = r.state;
  r = applyVolumeWheel(state, 0.4, { deltaY: -2, deltaMode: WHEEL_DELTA_LINE });
  assert.equal(r.steps, 1); // 128px -> 1 step, 28px remainder
  assert.equal(r.volume, 0.42);
  assert.equal(r.state.accumulator, -28);

  const pageUp = applyVolumeWheel(IDLE_VOLUME_WHEEL, 0.4, { deltaY: -1, deltaMode: WHEEL_DELTA_PAGE });
  assert.equal(pageUp.steps, 1);
  assert.equal(pageUp.volume, 0.42);

  const pageDown = applyVolumeWheel(IDLE_VOLUME_WHEEL, 0.4, { deltaY: 1, deltaMode: WHEEL_DELTA_PAGE });
  assert.equal(pageDown.steps, -1);
  assert.equal(pageDown.volume, 0.38);
});

test("touchpad small deltas accumulate to 100px per 2% and reset on direction reversal", () => {
  let state = IDLE_VOLUME_WHEEL;
  let volume = 0.5;
  for (let i = 0; i < 3; i += 1) {
    const r = applyVolumeWheel(state, volume, { deltaY: -30, deltaMode: WHEEL_DELTA_PIXEL });
    assert.equal(r.steps, 0);
    assert.equal(r.handled, true);
    state = r.state;
  }
  assert.equal(state.accumulator, -90);

  // Reversing direction clears the -90px accumulator before adding +20px.
  const reversed = applyVolumeWheel(state, volume, { deltaY: 20, deltaMode: WHEEL_DELTA_PIXEL });
  assert.equal(reversed.steps, 0);
  assert.equal(reversed.state.accumulator, 20);

  // Reach 100px downward -> -2%.
  state = reversed.state;
  state = applyVolumeWheel(state, volume, { deltaY: 40, deltaMode: WHEEL_DELTA_PIXEL }).state;
  const stepped = applyVolumeWheel(state, volume, { deltaY: 40, deltaMode: WHEEL_DELTA_PIXEL });
  assert.equal(stepped.steps, -1);
  assert.equal(stepped.volume, 0.48);
  assert.equal(stepped.state.accumulator, 0);
});

test("clamps to [0, 1], aligns to 1% precision, and ignores ctrlKey zoom gestures", () => {
  const clampedHigh = applyVolumeWheel(IDLE_VOLUME_WHEEL, 0.99, { deltaY: -100, deltaMode: WHEEL_DELTA_PIXEL });
  assert.equal(clampedHigh.volume, 1);
  assert.equal(clampedHigh.changed, true);

  const atCeiling = applyVolumeWheel(IDLE_VOLUME_WHEEL, 1, { deltaY: -100, deltaMode: WHEEL_DELTA_PIXEL });
  assert.equal(atCeiling.volume, 1);
  assert.equal(atCeiling.changed, false);
  assert.equal(atCeiling.steps, 1);

  const clampedLow = applyVolumeWheel(IDLE_VOLUME_WHEEL, 0.01, { deltaY: 100, deltaMode: WHEEL_DELTA_PIXEL });
  assert.equal(clampedLow.volume, 0);

  // 0.1 + 0.02 stays exact 0.12 without float drift
  const exact = applyVolumeWheel(IDLE_VOLUME_WHEEL, 0.1, { deltaY: -100, deltaMode: WHEEL_DELTA_PIXEL });
  assert.equal(exact.volume, 0.12);
  assert.equal(normalizeVolume(0.436), 0.44);

  const zoom = applyVolumeWheel(IDLE_VOLUME_WHEEL, 0.5, { deltaY: -100, deltaMode: WHEEL_DELTA_PIXEL, ctrlKey: true });
  assert.equal(zoom.handled, false);
  assert.equal(zoom.steps, 0);
  assert.equal(zoom.volume, 0.5);
});
