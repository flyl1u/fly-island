import type { EverythingHit } from "./api.ts";

const UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

/** Folders have no meaningful size; unknown non-folder values show 0 B. */
export function formatSize(bytes: number, isDir: boolean): string {
  if (isDir) return "—";
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const text = unit === 0
    ? String(value)
    : value < 10 ? value.toFixed(1) : String(Math.round(value));
  return `${text} ${UNITS[unit]}`;
}

/** Locale-aware date + time label, or a dash when Everything has no timestamp. */
export function formatModified(ms: number, localeTag: string): string {
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  return new Intl.DateTimeFormat(localeTag, {
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).format(new Date(ms));
}

/** Stable newest-first ordering as a UI guard on top of Everything's own sort. */
export function sortByModifiedDesc(hits: EverythingHit[]): EverythingHit[] {
  return [...hits].sort((left, right) => right.modifiedMs - left.modifiedMs);
}
