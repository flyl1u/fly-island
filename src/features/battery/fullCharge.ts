/** At this charge, on AC, the collapsed readout gives up its slot. */
export const FULL_CHARGE_HIDE_PERCENT = 100;
/**
 * Below this the reading comes back. Hiding is sticky for the last two points on purpose: a
 * recharge wobbles between 99% and 100% at the very end, and a plain "hide at 100%" blinks the
 * slot each time it drops back.
 */
export const FULL_CHARGE_RESTORE_PERCENT = 98;

type FullChargeReading = {
  percent: number | null;
  pluggedIn: boolean | null;
};

/**
 * Whether the collapsed readout stays hidden. Hiding starts at full charge on AC, holds through
 * the top two points while the charge settles, and ends when the charger goes or the charge drops
 * below 98%. On battery the reading is always shown, and an unknown charge leaves the state alone.
 */
export function shouldHideFullReadout(hidden: boolean, snapshot: FullChargeReading | null, enabled: boolean): boolean {
  if (!enabled || snapshot === null) return false;
  const { percent, pluggedIn } = snapshot;
  if (percent === null) return hidden;
  if (pluggedIn === false || percent <= FULL_CHARGE_RESTORE_PERCENT) return false;
  return hidden || percent >= FULL_CHARGE_HIDE_PERCENT;
}

/** The expanded bar also treats an idle charge limit (e.g. 80%) on AC as full. */
export function isBatteryFullForBar(snapshot: (FullChargeReading & { charging: boolean | null }) | null): boolean {
  return snapshot?.pluggedIn === true && snapshot.percent !== null
    && (snapshot.percent >= 100 || (snapshot.charging === false && snapshot.percent >= 80));
}
