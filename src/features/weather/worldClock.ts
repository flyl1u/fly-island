/**
 * Pure world-clock data model, storage normalization, and DST-aware time math.
 * Relies solely on native Intl.DateTimeFormat (zero network, zero Rust changes).
 */
export const MAX_WORLD_CLOCKS = 5;
export const MAX_WORLD_CLOCK_LABEL_LENGTH = 12;

export type WorldClockItem = {
  id: string;
  timeZone: string;
  label: string;
};

export type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

export type WorldClockReading = WorldClockItem & {
  time: string;
  dayOffset: number;
  diffMinutes: number;
  utcOffsetMinutes: number;
  utcOffset: string;
  isDaytime: boolean;
};

const validZoneCache = new Map<string, boolean>();
const partsFormatterCache = new Map<string, Intl.DateTimeFormat>();

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

/** Validates an IANA time zone via native Intl (cached for O(1) repeated checks). */
export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 100) return false;
  const cached = validZoneCache.get(trimmed);
  if (cached !== undefined) return cached;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: trimmed });
    validZoneCache.set(trimmed, true);
    return true;
  } catch {
    validZoneCache.set(trimmed, false);
    return false;
  }
}

/** Normalizes a custom short label to 1..12 trimmed Unicode code points, or empty string if invalid. */
export function normalizeWorldClockLabel(value: unknown): string {
  if (typeof value !== "string") return "";
  const compact = value.replace(/\s+/g, " ").trim();
  if (!compact) return "";
  return [...compact].slice(0, MAX_WORLD_CLOCK_LABEL_LENGTH).join("").trim();
}

/** Validates, deduplicates by timeZone (case-insensitive), and caps stored world clocks at 5. */
export function normalizeWorldClocks(value: unknown): WorldClockItem[] {
  if (!Array.isArray(value)) return [];
  const seenZones = new Set<string>();
  const seenIds = new Set<string>();
  const result: WorldClockItem[] = [];
  for (const raw of value) {
    if (result.length >= MAX_WORLD_CLOCKS) break;
    const item = record(raw);
    if (typeof item.id !== "string") continue;
    const id = item.id.trim().slice(0, 80);
    if (!id || seenIds.has(id)) continue;
    if (typeof item.timeZone !== "string") continue;
    const timeZone = item.timeZone.trim();
    if (!isValidTimeZone(timeZone)) continue;
    const zoneKey = timeZone.toLowerCase();
    if (seenZones.has(zoneKey)) continue;
    const label = normalizeWorldClockLabel(item.label);
    if (!label) continue;
    seenIds.add(id);
    seenZones.add(zoneKey);
    result.push({ id, timeZone, label });
  }
  return result;
}

export function createWorldClockItem(timeZone: string, label: string): WorldClockItem | null {
  const trimmedZone = timeZone.trim();
  const normalizedLabel = normalizeWorldClockLabel(label);
  if (!isValidTimeZone(trimmedZone) || !normalizedLabel) return null;
  const slug = trimmedZone.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return { id: `wc-${slug || "tz"}`, timeZone: trimmedZone, label: normalizedLabel };
}

export function addWorldClock(list: readonly WorldClockItem[], timeZone: string, label: string): WorldClockItem[] | null {
  if (list.length >= MAX_WORLD_CLOCKS) return null;
  const item = createWorldClockItem(timeZone, label);
  if (!item) return null;
  const zoneKey = item.timeZone.toLowerCase();
  if (list.some((existing) => existing.timeZone.toLowerCase() === zoneKey)) return null;
  const existingIds = new Set(list.map((existing) => existing.id));
  let id = item.id;
  let suffix = 2;
  while (existingIds.has(id)) {
    id = `${item.id}-${suffix++}`;
  }
  return [...list, { ...item, id }];
}

export function removeWorldClock(list: readonly WorldClockItem[], id: string): WorldClockItem[] {
  return list.filter((item) => item.id !== id);
}

export function renameWorldClock(list: readonly WorldClockItem[], id: string, label: string): WorldClockItem[] | null {
  const normalized = normalizeWorldClockLabel(label);
  if (!normalized) return null;
  let changed = false;
  const next = list.map((item) => {
    if (item.id !== id) return item;
    if (item.label === normalized) return item;
    changed = true;
    return { ...item, label: normalized };
  });
  return changed ? next : null;
}

export function pinWorldClock(list: readonly WorldClockItem[], id: string): WorldClockItem[] {
  const index = list.findIndex((item) => item.id === id);
  if (index <= 0) return [...list];
  const target = list[index];
  return [target, ...list.slice(0, index), ...list.slice(index + 1)];
}

export function moveWorldClock(list: readonly WorldClockItem[], id: string, direction: -1 | 1): WorldClockItem[] {
  const index = list.findIndex((item) => item.id === id);
  if (index < 0) return [...list];
  const target = index + direction;
  if (target < 0 || target >= list.length) return [...list];
  const next = [...list];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

function partsFormatter(timeZone?: string): Intl.DateTimeFormat {
  const key = timeZone ?? "__local__";
  const cached = partsFormatterCache.get(key);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  partsFormatterCache.set(key, formatter);
  return formatter;
}

export function getZonedParts(date: Date, timeZone?: string): ZonedParts {
  const parts = partsFormatter(timeZone).formatToParts(date);
  let year = 0;
  let month = 1;
  let day = 1;
  let hour = 0;
  let minute = 0;
  let second = 0;
  for (const part of parts) {
    if (part.type === "year") year = Number(part.value);
    else if (part.type === "month") month = Number(part.value);
    else if (part.type === "day") day = Number(part.value);
    else if (part.type === "hour") hour = Number(part.value) % 24;
    else if (part.type === "minute") minute = Number(part.value);
    else if (part.type === "second") second = Number(part.value);
  }
  return { year, month, day, hour, minute, second };
}

export function formatZonedTime(date: Date, timeZone?: string): string {
  const { hour, minute } = getZonedParts(date, timeZone);
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** Exact UTC offset in minutes at instant `date` (DST-accurate via Intl parts). */
export function getUtcOffsetMinutes(date: Date, timeZone?: string): number {
  const parts = getZonedParts(date, timeZone);
  const zonedAsUtcMs = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  const actualUtcMs = Math.floor(date.getTime() / 1000) * 1000;
  return Math.round((zonedAsUtcMs - actualUtcMs) / 60_000);
}

/** Difference in minutes: targetTimeZone minus localTimeZone (or system local when omitted). */
export function getRelativeOffsetMinutes(date: Date, targetTimeZone: string, localTimeZone?: string): number {
  return getUtcOffsetMinutes(date, targetTimeZone) - getUtcOffsetMinutes(date, localTimeZone);
}

/** Calendar day difference (-1 yesterday, 0 today, +1 tomorrow) relative to local time zone. */
export function getDayOffset(date: Date, targetTimeZone: string, localTimeZone?: string): number {
  const target = getZonedParts(date, targetTimeZone);
  const local = getZonedParts(date, localTimeZone);
  const targetDay = Date.UTC(target.year, target.month - 1, target.day);
  const localDay = Date.UTC(local.year, local.month - 1, local.day);
  return Math.round((targetDay - localDay) / 86_400_000);
}

export function formatUtcOffset(offsetMinutes: number): string {
  if (offsetMinutes === 0) return "UTC";
  const sign = offsetMinutes > 0 ? "+" : "-";
  const abs = Math.abs(offsetMinutes);
  const hours = Math.floor(abs / 60);
  const minutes = abs % 60;
  return minutes === 0 ? `UTC${sign}${hours}` : `UTC${sign}${hours}:${String(minutes).padStart(2, "0")}`;
}

export function formatRelativeOffset(diffMinutes: number, sameAsLocalLabel: string): string {
  if (diffMinutes === 0) return sameAsLocalLabel;
  const sign = diffMinutes > 0 ? "+" : "-";
  const abs = Math.abs(diffMinutes);
  if (abs % 60 === 0) return `${sign}${abs / 60}h`;
  const hours = Number((abs / 60).toFixed(2));
  return `${sign}${hours}h`;
}

/** 06:00–18:59 is daytime; 19:00–05:59 is nighttime. */
export function isDaytimeHour(hour: number): boolean {
  return hour >= 6 && hour < 19;
}

export function getWorldClockReading(item: WorldClockItem, date: Date, localTimeZone?: string): WorldClockReading {
  const parts = getZonedParts(date, item.timeZone);
  const utcOffsetMinutes = getUtcOffsetMinutes(date, item.timeZone);
  const localOffsetMinutes = getUtcOffsetMinutes(date, localTimeZone);
  return {
    ...item,
    time: `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`,
    dayOffset: getDayOffset(date, item.timeZone, localTimeZone),
    diffMinutes: utcOffsetMinutes - localOffsetMinutes,
    utcOffsetMinutes,
    utcOffset: formatUtcOffset(utcOffsetMinutes),
    isDaytime: isDaytimeHour(parts.hour),
  };
}

export function getLocalTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function formatLocalDate(date: Date, localeTag: string, timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat(localeTag, {
      timeZone,
      month: "short",
      day: "numeric",
      weekday: "short",
    }).format(date);
  } catch {
    const parts = getZonedParts(date, timeZone);
    return `${parts.month}/${parts.day}`;
  }
}
