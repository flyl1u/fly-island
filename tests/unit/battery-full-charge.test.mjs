import assert from "node:assert/strict";
import test from "node:test";
import {
  FULL_CHARGE_HIDE_PERCENT,
  FULL_CHARGE_RESTORE_PERCENT,
  shouldHideFullReadout,
} from "../../src/features/battery/fullCharge.ts";

const ac = (percent) => ({ percent, pluggedIn: true });
const battery = (percent) => ({ percent, pluggedIn: false });

test("the full-charge reading hides at 100% on AC and stays hidden down to 98%", () => {
  assert.equal(FULL_CHARGE_HIDE_PERCENT, 100);
  assert.equal(FULL_CHARGE_RESTORE_PERCENT, 98);
  assert.equal(shouldHideFullReadout(false, ac(99), true), false);
  assert.equal(shouldHideFullReadout(false, ac(100), true), true);
  // Sticky through the top two points, so a recharge does not blink the slot at the very end.
  assert.equal(shouldHideFullReadout(true, ac(99), true), true);
  assert.equal(shouldHideFullReadout(true, ac(98), true), false);
  // Released, it stays released on the way back up.
  assert.equal(shouldHideFullReadout(false, ac(99), true), false);
});

test("unplugging at full charge shows the reading, and a disabled setting always shows it", () => {
  assert.equal(shouldHideFullReadout(true, battery(100), true), false);
  assert.equal(shouldHideFullReadout(true, battery(99), true), false);
  assert.equal(shouldHideFullReadout(false, ac(100), false), false);
  // Re-enabling at 99% starts from a shown reading instead of an old sticky state.
  assert.equal(shouldHideFullReadout(true, ac(99), false), false);
});

test("no battery and an unknown charge leave the reading alone", () => {
  assert.equal(shouldHideFullReadout(false, null, true), false);
  assert.equal(shouldHideFullReadout(true, { percent: null, pluggedIn: true }, true), true);
  assert.equal(shouldHideFullReadout(false, { percent: null, pluggedIn: false }, true), false);
  // An unknown charger counts as AC, the way the readout already treats it.
  assert.equal(shouldHideFullReadout(false, { percent: 100, pluggedIn: null }, true), true);
  assert.equal(shouldHideFullReadout(false, { percent: 71, pluggedIn: null }, true), false);
});
