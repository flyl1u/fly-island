import { LOW_BATTERY_THRESHOLD, type BatteryDevice } from "./model.ts";

/** Charging, or back at or above the threshold plus this, arms the next alert. */
export const LOW_BATTERY_RESET_MARGIN = 10;
/** How long the collapsed island shows the line. */
export const BATTERY_ALERT_MS = 6000;

export type BatteryAlert = { id: string; name: string; percent: number };

type Entry = { alerted: boolean };
export type LowBatteryState = Map<string, Entry>;

export function createLowBatteryState(): LowBatteryState {
  return new Map();
}

/**
 * A device at or below the configured threshold alerts once per discharge.
 * Charging or reaching the threshold plus LOW_BATTERY_RESET_MARGIN (10), capped
 * at 100%, arms the next alert. Rechecking an existing reading after a settings
 * change keeps the previous alert state so moving the threshold cannot rearm it.
 */
export function takeLowBatteryAlert(
  state: LowBatteryState,
  devices: BatteryDevice[],
  complete = true,
  threshold: number = LOW_BATTERY_THRESHOLD.defaultValue,
  { recheck = false }: { recheck?: boolean } = {},
): BatteryAlert | null {
  const reset = Math.min(100, threshold + LOW_BATTERY_RESET_MARGIN);
  const seen = new Set<string>();
  let alert: BatteryAlert | null = null;

  for (const device of devices) {
    seen.add(device.id);
    if (device.percent === null || device.state !== "current" || device.receiverOnly || device.unconfirmed) continue;

    const entry = state.get(device.id) ?? { alerted: false };
    state.set(device.id, entry);

    if (device.charging === true || device.percent >= reset) {
      if (!recheck) entry.alerted = false;
      continue;
    }
    if (device.percent > threshold || entry.alerted) continue;

    if (alert === null) {
      entry.alerted = true;
      alert = { id: device.id, name: device.name, percent: device.percent };
    }
  }

  if (complete && !recheck) {
    for (const id of state.keys()) {
      if (!seen.has(id)) state.delete(id);
    }
  }
  return alert;
}
