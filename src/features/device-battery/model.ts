export type DeviceBatterySettings = {
  speakerId: string;
  headsetId: string;
  /** Low-battery warning: on or off, and the percentage that triggers it. */
  lowBattery: { enabled: boolean; percent: number };
};
export const LOW_BATTERY_THRESHOLD = { min: 5, max: 50, step: 5, defaultValue: 20 } as const;

export const DEFAULT_DEVICE_BATTERY: DeviceBatterySettings = {
  speakerId: "",
  headsetId: "",
  lowBattery: { enabled: true, percent: LOW_BATTERY_THRESHOLD.defaultValue },
};
function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function text(value: unknown) { return typeof value === "string" ? value.slice(0, 4096) : ""; }
function normalizeLowBatteryPercent(value: unknown): number {
  const { min, max, step, defaultValue } = LOW_BATTERY_THRESHOLD;
  if (typeof value !== "number" || !Number.isFinite(value)) return defaultValue;
  const bounded = Math.min(max, Math.max(min, value));
  return min + Math.round((bounded - min) / step) * step;
}
export function normalizeDeviceBatterySettings(value: unknown): DeviceBatterySettings {
  const v = object(value);
  const low = object(v.lowBattery);
  return {
    speakerId: text(v.speakerId),
    headsetId: text(v.headsetId),
    lowBattery: {
      enabled: typeof low.enabled === "boolean" ? low.enabled : DEFAULT_DEVICE_BATTERY.lowBattery.enabled,
      percent: normalizeLowBatteryPercent(low.percent),
    },
  };
}
// Projections of the headless helper's AudioReading and engine schema-2 devices.
export type AudioSnapshot = { currentId: string; succeeded: boolean; error: string; devices: { id: string; name: string }[] };
export type BatteryDevice = { id: string; name: string; kind: string; percent: number | null; charging: boolean | null; approximate: boolean; unconfirmed: boolean; receiverOnly: boolean; state: "current" | "cached" | "unknown"; confirmedAt: string };
export type BatterySnapshot = { devices: BatteryDevice[]; errors: string[] };
export function normalizeAudio(value: unknown): AudioSnapshot {
  const v = object(value);
  if (!Array.isArray(v.Devices)) throw new Error("Invalid audio response");
  return { currentId: text(v.ConsoleOutputId), succeeded: v.OperationSucceeded === true, error: text(v.Error),
    devices: v.Devices.flatMap((item) => {
      const d = object(item);
      return d.Flow === 0 && text(d.Id) ? [{ id: text(d.Id), name: text(d.Name) || text(d.Id) }] : [];
    }) };
}
export function normalizeBatteries(value: unknown): BatterySnapshot {
  const v = object(value);
  if (!Array.isArray(v.devices)) throw new Error("Invalid battery response");
  const seen = new Set<string>();
  return { errors: Array.isArray(v.errors) ? v.errors.filter((x): x is string => typeof x === "string") : [],
    devices: v.devices.slice(0, 66).flatMap((item) => {
      const d = object(item);
      const id = text(d.id);
      if (!id || seen.has(id)) return [];
      seen.add(id);
      const percent = typeof d.percent === "number" && Number.isFinite(d.percent) && d.percent >= 0 && d.percent <= 100 ? d.percent : null;
      const state = d.measurementState === "current" || d.measurementState === "cached" ? d.measurementState : "unknown";
      return [{ id, name: text(d.name) || id, kind: text(d.kind), percent, charging: typeof d.charging === "boolean" ? d.charging : null,
        approximate: d.approximate === true, unconfirmed: d.unconfirmed === true, receiverOnly: d.receiverOnly === true, state, confirmedAt: text(d.confirmedAtUtc) }];
    }) };
}
