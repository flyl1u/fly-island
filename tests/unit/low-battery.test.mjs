import assert from "node:assert/strict";
import test from "node:test";
import { createLowBatteryState, takeLowBatteryAlert } from "../../src/features/device-battery/lowBattery.ts";
import { normalizeDeviceBatterySettings } from "../../src/features/device-battery/model.ts";

const headset = (percent, patch = {}) => ({
  id: "hyperx:06be",
  name: "HyperX Cloud III S Wireless",
  kind: "headset",
  percent,
  charging: false,
  approximate: false,
  unconfirmed: false,
  receiverOnly: false,
  state: "current",
  confirmedAt: "",
  ...patch,
});

test("a low reading alerts once and stays quiet while it drains", () => {
  const state = createLowBatteryState();
  assert.deepEqual(takeLowBatteryAlert(state, [headset(18)]), {
    id: "hyperx:06be",
    name: "HyperX Cloud III S Wireless",
    percent: 18,
  });
  assert.equal(takeLowBatteryAlert(state, [headset(15)]), null);
  assert.equal(takeLowBatteryAlert(state, [headset(9)]), null);
});

test("charging clears the alert so the next discharge alerts again", () => {
  const state = createLowBatteryState();
  takeLowBatteryAlert(state, [headset(18)]);
  assert.equal(takeLowBatteryAlert(state, [headset(18, { charging: true })]), null);
  assert.equal(takeLowBatteryAlert(state, [headset(17, { charging: true })]), null);
  assert.deepEqual(takeLowBatteryAlert(state, [headset(16)]), {
    id: "hyperx:06be",
    name: "HyperX Cloud III S Wireless",
    percent: 16,
  });
});

test("the default threshold alerts at 20% but not at 21%", () => {
  const state = createLowBatteryState();
  assert.equal(takeLowBatteryAlert(state, [headset(21)]), null);
  assert.equal(takeLowBatteryAlert(state, [headset(20)])?.percent, 20);
  assert.equal(takeLowBatteryAlert(state, [headset(29)]), null);
  assert.equal(takeLowBatteryAlert(state, [headset(20)]), null);
  assert.equal(takeLowBatteryAlert(state, [headset(30)]), null);
  assert.equal(takeLowBatteryAlert(state, [headset(20)])?.percent, 20);
});

test("a custom 30% threshold warns at 25% and ignores 31%", () => {
  const state = createLowBatteryState();
  assert.equal(takeLowBatteryAlert(state, [headset(31)], true, 30), null);
  assert.equal(takeLowBatteryAlert(state, [headset(25)], true, 30)?.percent, 25);
});

test("a custom threshold rearms after charging", () => {
  const state = createLowBatteryState();
  assert.equal(takeLowBatteryAlert(state, [headset(25)], true, 30)?.percent, 25);
  assert.equal(takeLowBatteryAlert(state, [headset(25, { charging: true })], true, 30), null);
  assert.equal(takeLowBatteryAlert(state, [headset(25)], true, 30)?.percent, 25);
});

for (const [threshold, low, belowReset, reset] of [
  [30, 25, 35, 40],
  [30, 25, 39, 41],
  [50, 50, 59, 60],
  [5, 5, 14, 15],
  [95, 95, 99, 100],
]) {
  test(`a ${threshold}% threshold can alert again after recovery to ${reset}%`, () => {
    const state = createLowBatteryState();
    const take = (percent) => takeLowBatteryAlert(state, [headset(percent)], true, threshold);
    assert.equal(take(low)?.percent, low);
    assert.equal(take(belowReset), null);
    assert.equal(take(low), null);
    assert.equal(take(reset), null);
    assert.equal(take(low)?.percent, low);
  });
}

test("lowering the threshold on the same reading cannot rearm a device", () => {
  const state = createLowBatteryState();
  const devices = [headset(25)];
  assert.equal(takeLowBatteryAlert(state, devices, true, 30)?.percent, 25);
  assert.equal(takeLowBatteryAlert(state, devices, true, 5, { recheck: true }), null);
  assert.equal(takeLowBatteryAlert(state, devices, true, 30, { recheck: true }), null);
});

test("an unknown level is ignored", () => {
  const state = createLowBatteryState();
  assert.equal(takeLowBatteryAlert(state, [headset(null)]), null);
});

test("cached and unconfirmed readings cannot alert or rearm a device", () => {
  const state = createLowBatteryState();
  assert.equal(takeLowBatteryAlert(state, [headset(18, { state: "cached" })]), null);
  assert.equal(takeLowBatteryAlert(state, [headset(18, { unconfirmed: true })]), null);
  assert.equal(takeLowBatteryAlert(state, [headset(18)])?.percent, 18);
  assert.equal(takeLowBatteryAlert(state, [], false), null);
  assert.equal(takeLowBatteryAlert(state, [headset(35, { state: "cached" })]), null);
  assert.equal(takeLowBatteryAlert(state, [headset(17)]), null);
});

test("a device that disappears forgets its alert state", () => {
  const state = createLowBatteryState();
  takeLowBatteryAlert(state, [headset(18)]);
  assert.equal(takeLowBatteryAlert(state, []), null);
  assert.equal(state.size, 0);
  assert.deepEqual(takeLowBatteryAlert(state, [headset(17)]), {
    id: "hyperx:06be",
    name: "HyperX Cloud III S Wireless",
    percent: 17,
  });
});

test("legacy device battery settings keep their bindings and get the alert defaults", () => {
  const bindings = { speakerId: "speakers", headsetId: "headphones" };
  for (const lowBattery of [undefined, null, [], "off", {}]) {
    assert.deepEqual(normalizeDeviceBatterySettings({ ...bindings, lowBattery }), {
      ...bindings,
      lowBattery: { enabled: true, percent: 20 },
    });
  }
  assert.deepEqual(normalizeDeviceBatterySettings(undefined), {
    speakerId: "", headsetId: "", lowBattery: { enabled: true, percent: 20 },
  });
});

test("thresholds are clamped and snapped to the nearest slider step", () => {
  for (const [percent, expected] of [
    [0, 5], [3, 5], [77, 50], [-5, 5], [5, 5], [50, 50], [23, 25], [22, 20], [22.5, 25],
  ]) {
    const normalized = normalizeDeviceBatterySettings({ lowBattery: { enabled: false, percent } });
    assert.deepEqual(normalized.lowBattery, { enabled: false, percent: expected });
  }
});

test("invalid alert settings fall back to their defaults independently", () => {
  for (const percent of ["25", NaN, Infinity, -Infinity, true, null, undefined]) {
    const normalized = normalizeDeviceBatterySettings({ lowBattery: { enabled: false, percent } });
    assert.deepEqual(normalized.lowBattery, { enabled: false, percent: 20 });
  }
  for (const enabled of ["false", 0, null, undefined]) {
    const normalized = normalizeDeviceBatterySettings({ lowBattery: { enabled, percent: 23 } });
    assert.deepEqual(normalized.lowBattery, { enabled: true, percent: 25 });
  }
});
