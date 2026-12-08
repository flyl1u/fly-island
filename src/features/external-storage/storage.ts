import {
  DEFAULT_EXTERNAL_PREFERENCES, EXTERNAL_SORT_KEYS, EXTERNAL_VIEWS, SNOOZE_OPTIONS,
  type ExternalPreferences, type ExternalSortKey, type ExternalView,
} from "./types.ts";

/** New localStorage keys; both are documented in docs/architecture/contracts.md. */
export const IGNORED_KEY = "fly-island-external-storage-ignored";
export const PREFERENCES_KEY = "fly-island-external-storage-preferences";

function read(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private windows and full storage must not break the island.
  }
}

export function normalizeIgnored(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set<string>();
  for (const item of value) {
    if (typeof item === "string" && item.length > 0 && item.length <= 256) ids.add(item);
  }
  return [...ids];
}

export function loadIgnored(): string[] {
  return normalizeIgnored(read(IGNORED_KEY));
}

export function saveIgnored(ids: readonly string[]): void {
  write(IGNORED_KEY, normalizeIgnored([...ids]));
}

export function normalizePreferences(value: unknown): ExternalPreferences {
  if (!value || typeof value !== "object") return { ...DEFAULT_EXTERNAL_PREFERENCES };
  const candidate = value as Partial<ExternalPreferences>;
  const minutes = typeof candidate.snoozeMinutes === "number" && Number.isFinite(candidate.snoozeMinutes)
    ? SNOOZE_OPTIONS.reduce((best, option) =>
      Math.abs(option - candidate.snoozeMinutes!) < Math.abs(best - candidate.snoozeMinutes!) ? option : best,
      SNOOZE_OPTIONS[0])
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
  return normalizePreferences(read(PREFERENCES_KEY));
}

export function savePreferences(preferences: ExternalPreferences): void {
  write(PREFERENCES_KEY, normalizePreferences(preferences));
}
