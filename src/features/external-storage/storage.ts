import { readJson, writeJson } from "../../lib/storage.ts";
import {
  DEFAULT_EXTERNAL_PREFERENCES, EXTERNAL_SORT_KEYS, EXTERNAL_VIEWS, SNOOZE_OPTIONS,
  type ExternalPreferences, type ExternalSortKey, type ExternalView,
} from "./types.ts";

/** New localStorage keys; both are documented in docs/architecture/contracts.md. */
export const IGNORED_KEY = "fly-island-external-storage-ignored";
export const PREFERENCES_KEY = "fly-island-external-storage-preferences";

/** The keys this feature owns, for the cross-window `storage` listener. */
export const STORAGE_KEYS: readonly string[] = [IGNORED_KEY, PREFERENCES_KEY];

export function normalizeIgnored(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set<string>();
  for (const item of value) {
    if (typeof item === "string" && item.length > 0 && item.length <= 256) ids.add(item);
  }
  return [...ids];
}

export function loadIgnored(): string[] {
  return normalizeIgnored(readJson(IGNORED_KEY));
}

export function saveIgnored(ids: readonly string[]): void {
  writeJson(IGNORED_KEY, normalizeIgnored([...ids]));
}

/** Nearest option in the shared list, so a hand-edited number still means something. */
export function nearestSnooze(minutes: number): number {
  return SNOOZE_OPTIONS.reduce(
    (best, option) => (Math.abs(option - minutes) < Math.abs(best - minutes) ? option : best),
    SNOOZE_OPTIONS[0],
  );
}

export function normalizePreferences(value: unknown): ExternalPreferences {
  if (!value || typeof value !== "object") return { ...DEFAULT_EXTERNAL_PREFERENCES };
  const candidate = value as Partial<ExternalPreferences>;
  const minutes = typeof candidate.snoozeMinutes === "number" && Number.isFinite(candidate.snoozeMinutes)
    ? nearestSnooze(candidate.snoozeMinutes)
    : DEFAULT_EXTERNAL_PREFERENCES.snoozeMinutes;
  const maxRows = typeof candidate.maxRows === "number" && Number.isFinite(candidate.maxRows)
    ? Math.min(20, Math.max(3, Math.round(candidate.maxRows)))
    : DEFAULT_EXTERNAL_PREFERENCES.maxRows;
  const view = EXTERNAL_VIEWS.includes(candidate.view as ExternalView)
    ? (candidate.view as ExternalView)
    : DEFAULT_EXTERNAL_PREFERENCES.view;
  const sortKey = EXTERNAL_SORT_KEYS.includes(candidate.sortKey as ExternalSortKey)
    ? (candidate.sortKey as ExternalSortKey)
    : DEFAULT_EXTERNAL_PREFERENCES.sortKey;
  return {
    snoozeMinutes: minutes,
    autoOpen: typeof candidate.autoOpen === "boolean" ? candidate.autoOpen : DEFAULT_EXTERNAL_PREFERENCES.autoOpen,
    maxRows,
    view,
    sortKey,
    sortAsc: typeof candidate.sortAsc === "boolean" ? candidate.sortAsc : DEFAULT_EXTERNAL_PREFERENCES.sortAsc,
  };
}

export function loadPreferences(): ExternalPreferences {
  return normalizePreferences(readJson(PREFERENCES_KEY));
}

export function savePreferences(preferences: ExternalPreferences): void {
  writeJson(PREFERENCES_KEY, normalizePreferences(preferences));
}
