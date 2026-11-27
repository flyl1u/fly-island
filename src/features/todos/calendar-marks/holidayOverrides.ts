import { readJson, writeJson } from "../../../lib/storage.ts";
import { setHolidayOverrides, type YearPlan } from "./holidays.ts";

export const HOLIDAY_OVERRIDES_KEY = "fly-island-holiday-overrides";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Network-refreshed years, keyed by year; replaces the built-in plan for that year. */
export type HolidayOverrides = Partial<Record<number, YearPlan>>;

function plan(value: unknown): YearPlan | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (!Array.isArray(raw.breaks) || !Array.isArray(raw.workdays)) return null;
  const breaks = raw.breaks.slice(0, 60).flatMap((item) => {
    if (item === null || typeof item !== "object" || Array.isArray(item)) return [];
    const row = item as Record<string, unknown>;
    if (typeof row.name !== "string" || row.name.length > 40) return [];
    if (typeof row.from !== "string" || !DATE.test(row.from)) return [];
    if (row.to !== undefined && (typeof row.to !== "string" || !DATE.test(row.to))) return [];
    return [{ name: row.name, from: row.from, to: row.to as string | undefined }];
  });
  const workdays = raw.workdays.slice(0, 60).filter((item): item is string => typeof item === "string" && DATE.test(item));
  return { breaks, workdays };
}

export function normalizeHolidayOverrides(value: unknown): HolidayOverrides {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
  const result: HolidayOverrides = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const year = Number(key);
    if (!/^\d{4}$/.test(key) || !Number.isInteger(year) || year < 2020 || year > 2100) continue;
    const parsed = plan(raw);
    if (parsed) result[year] = parsed;
  }
  return result;
}

export function loadHolidayOverrides(): HolidayOverrides {
  return normalizeHolidayOverrides(readJson(HOLIDAY_OVERRIDES_KEY));
}

/** Save, apply in this window, and let the storage event update the other windows. */
export function saveHolidayOverrides(overrides: HolidayOverrides): boolean {
  if (!writeJson(HOLIDAY_OVERRIDES_KEY, overrides)) return false;
  setHolidayOverrides(overrides);
  return true;
}

/** Call once from the app entry in every window; overrides stay live across windows. */
export function initHolidayOverrides(): void {
  setHolidayOverrides(loadHolidayOverrides());
  window.addEventListener("storage", (event) => {
    if (event.key === null || event.key === HOLIDAY_OVERRIDES_KEY) {
      setHolidayOverrides(loadHolidayOverrides());
    }
  });
}
