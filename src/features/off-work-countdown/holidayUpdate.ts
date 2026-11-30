import type { HolidayOverrides } from "../todos/calendar-marks/holidayOverrides.ts";
import type { YearPlan } from "../todos/calendar-marks/holidays.ts";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** holiday-cn uses Chinese names; the shared calendar marks use stable English keys. */
const NAME_KEYS: Readonly<Record<string, string>> = {
  元旦: "newYear", 春节: "springFestival", 清明节: "qingming", 劳动节: "labour",
  端午节: "dragonBoat", 中秋节: "midAutumn", 国庆节: "nationalDay",
};

type RawDay = { name?: unknown; date?: unknown; isOffDay?: unknown };

export function parseHolidayJson(raw: string, expectedYear: number): YearPlan | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) return null;
  const root = data as Record<string, unknown>;
  if (root.year !== expectedYear || !Array.isArray(root.days) || root.days.length > 400) return null;

  const breaks: { name: string; from: string; to?: string }[] = [];
  const workdays: string[] = [];
  let open: { name: string; from: string; to: string } | null = null;

  const close = () => {
    if (open) {
      const entry: { name: string; from: string; to?: string } = { name: open.name, from: open.from };
      if (open.to !== open.from) entry.to = open.to;
      breaks.push(entry);
    }
    open = null;
  };

  for (const item of root.days) {
    if (item === null || typeof item !== "object" || Array.isArray(item)) return null;
    const day = item as RawDay;
    if (typeof day.date !== "string" || !DATE.test(day.date) || !day.date.startsWith(`${expectedYear}-`)) return null;
    if (typeof day.name !== "string" || day.name.length > 40) return null;
    if (typeof day.isOffDay !== "boolean") return null;
    if (!day.isOffDay) {
      close();
      workdays.push(day.date);
      continue;
    }
    const name = NAME_KEYS[day.name] ?? day.name;
    if (open && (open.name !== name || day.date !== addOneDay(open.to))) close();
    if (open) open.to = day.date;
    else open = { name, from: day.date, to: day.date };
  }
  close();
  return { breaks, workdays };
}

function addOneDay(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const next = new Date(year ?? 1970, (month ?? 1) - 1, (day ?? 1) + 1);
  const part = (value: number) => String(value).padStart(2, "0");
  return `${next.getFullYear()}-${part(next.getMonth() + 1)}-${part(next.getDate())}`;
}

/** Parse every downloaded year; a single bad response leaves that year on its built-in table. */
export function parseHolidayResponses(responses: Readonly<Record<string, string>>): HolidayOverrides {
  const result: HolidayOverrides = {};
  for (const [key, raw] of Object.entries(responses)) {
    const year = Number(key);
    if (!/^\d{4}$/.test(key) || !Number.isInteger(year)) continue;
    const parsed = parseHolidayJson(raw, year);
    if (parsed) result[year] = parsed;
  }
  return result;
}
