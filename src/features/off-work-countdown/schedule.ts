// Reuse the calendar's official mainland China notice data (2025–2027) instead of keeping a
// second copy here; the maintenance flow in docs/holidays.md stays the single source of truth.
import { coveredYears, holidayOn, yearPlan } from "../todos/calendar-marks/holidays.ts";
import type { CountdownSnapshot, WorkCountdownPhase, WorkCountdownSettings } from "./types.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_PAYDAY_SHIFT_DAYS = 31;

/** Local calendar day, so a day near midnight never shifts to the neighbouring date. */
export function dateKey(date: Date): string {
  const part = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())}`;
}

export function fromDateKey(key: string): Date {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1);
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + days);
  return next;
}

export function daysBetween(from: Date, to: Date): number {
  const first = new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime();
  const second = new Date(to.getFullYear(), to.getMonth(), to.getDate()).getTime();
  return Math.max(0, Math.round((second - first) / DAY_MS));
}

function mondayOf(date: Date): Date {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return monday;
}

function timeOn(date: Date, hhmm: string): Date {
  const [hours, minutes] = hhmm.split(":").map(Number);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), hours ?? 0, minutes ?? 0, 0, 0);
}

/** The translation key of the break covering this date; "" when a break has no name. */
function holidayNameOn(key: string): string | null {
  const mark = holidayOn(key);
  if (mark?.kind !== "off") return null;
  const plan = yearPlan(Number(key.slice(0, 4)));
  const breakOn = plan?.breaks.find((item) => key >= item.from && key <= (item.to ?? item.from));
  return breakOn?.name ?? "";
}

/**
 * Whether the day is a working day. Manual entries win over the built-in table, and makeup
 * workdays win over the regular weekend and holiday rules.
 */
export function isWorkday(date: Date, settings: WorkCountdownSettings): boolean {
  const key = dateKey(date);
  if (settings.customWorkdays.includes(key)) return true;
  if (settings.customHolidays.includes(key)) return false;
  const mark = holidayOn(key);
  if (mark?.kind === "work") return true;
  if (mark?.kind === "off") return false;

  const weekday = date.getDay();
  if (weekday === 0) return false;
  if (settings.workdayMode === "double") return weekday <= 5;
  if (settings.workdayMode === "single") return true;

  const anchor = fromDateKey(settings.bigWeekAnchor);
  const weeks = Math.round((mondayOf(date).getTime() - mondayOf(anchor).getTime()) / (7 * DAY_MS));
  // Anchor week is the big (two-day weekend) week; odd weeks drop the Sunday instead.
  return weeks % 2 === 0 ? weekday <= 5 : true;
}

/** The day's end of work, or null on a rest day / after the shift has already ended. */
export function offWorkDeadline(now: Date, settings: WorkCountdownSettings): number | null {
  if (!isWorkday(now, settings)) return null;
  const deadline = timeOn(now, settings.workEnd).getTime();
  return deadline > now.getTime() ? deadline : null;
}

export function secondsToOffWork(now: Date, settings: WorkCountdownSettings): number {
  const deadline = offWorkDeadline(now, settings);
  return deadline === null ? 0 : Math.max(0, Math.ceil((deadline - now.getTime()) / 1000));
}

/** The day's lunch start, or null when the toggle is off, today is a rest day or it has passed. */
export function lunchDeadline(now: Date, settings: WorkCountdownSettings): number | null {
  if (!settings.lunchEnabled || !isWorkday(now, settings)) return null;
  const deadline = timeOn(now, settings.lunchStart).getTime();
  return deadline > now.getTime() ? deadline : null;
}

/** Next working day's start, used for the after-work and rest-day countdowns. */
export function nextWorkStart(now: Date, settings: WorkCountdownSettings): number | null {
  for (let offset = 0; offset <= 366; offset += 1) {
    const candidate = addDays(now, offset);
    if (!isWorkday(candidate, settings)) continue;
    const start = timeOn(candidate, settings.workStart).getTime();
    if (start > now.getTime()) return start;
  }
  return null;
}

/** One source of truth for the headline and countdown target on both the expanded and collapsed island. */
export function countdownPhase(now: Date, settings: WorkCountdownSettings): WorkCountdownPhase {
  if (!isWorkday(now, settings)) return "rest";
  if (offWorkDeadline(now, settings) === null) return "afterWork";
  if (lunchDeadline(now, settings) !== null) return "lunch";
  return "work";
}

/** The absolute timestamp the visible countdown runs towards for the current phase. */
export function countdownDeadline(now: Date, settings: WorkCountdownSettings, phase: WorkCountdownPhase): number | null {
  if (phase === "lunch") return lunchDeadline(now, settings);
  if (phase === "afterWork" || phase === "rest") return nextWorkStart(now, settings);
  return offWorkDeadline(now, settings);
}

/** First Saturday / Sunday from today that is actually a rest day. */
export function daysToWeekend(now: Date, settings: WorkCountdownSettings): number {
  if (!isWorkday(now, settings)) return 0;
  for (let offset = 1; offset <= 7; offset += 1) {
    const candidate = addDays(now, offset);
    const weekday = candidate.getDay();
    if ((weekday === 0 || weekday === 6) && !isWorkday(candidate, settings)) return offset;
  }
  return 0;
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}

function paydayOfMonth(year: number, month: number, settings: WorkCountdownSettings): Date {
  const day = Math.min(Math.max(1, settings.payday), lastDayOfMonth(year, month));
  const target = new Date(year, month, day);
  if (settings.paydayAdjust === "none") return target;
  const step = settings.paydayAdjust === "previous" ? -1 : 1;
  let shifted = target;
  // Cap the search so a corrupt holiday table can never loop forever.
  for (let tries = 0; tries < MAX_PAYDAY_SHIFT_DAYS && !isWorkday(shifted, settings); tries += 1) {
    shifted = addDays(shifted, step);
  }
  return shifted;
}

export function paydayInfo(now: Date, settings: WorkCountdownSettings): { days: number; date: string } {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  // A deferred payday may belong to an earlier month; an advanced one may already have passed.
  const first = settings.paydayAdjust === "next" ? addDays(today, -MAX_PAYDAY_SHIFT_DAYS) : today;
  let month = first.getMonth();
  let target = paydayOfMonth(first.getFullYear(), month, settings);
  while (target < today) {
    month += 1;
    target = paydayOfMonth(first.getFullYear(), month, settings);
  }
  return { days: daysBetween(now, target), date: dateKey(target) };
}

export function holidayInfo(
  now: Date,
  settings: WorkCountdownSettings,
): { days: number; name: string; date: string } | null {
  const today = dateKey(now);
  const todayHoliday = holidayNameOn(today);
  if (todayHoliday !== null && !settings.customWorkdays.includes(today)) {
    return { days: 0, name: todayHoliday, date: today };
  }
  if (settings.customHolidays.includes(today)) return { days: 0, name: "", date: today };

  const candidates: { name: string; date: string }[] = [];
  for (const year of coveredYears()) {
    if (year < now.getFullYear()) continue;
    for (const item of yearPlan(year)?.breaks ?? []) {
      if (item.from > today) candidates.push({ name: item.name, date: item.from });
    }
  }
  for (const date of settings.customHolidays) {
    if (date > today) candidates.push({ name: "", date });
  }
  if (candidates.length === 0) return null;
  candidates.sort((left, right) => left.date.localeCompare(right.date));
  const next = candidates[0]!;
  return { days: daysBetween(now, fromDateKey(next.date)), name: next.name, date: next.date };
}

function workdaysInMonth(year: number, month: number, settings: WorkCountdownSettings): number {
  const total = new Date(year, month + 1, 0).getDate();
  let count = 0;
  for (let day = 1; day <= total; day += 1) {
    if (isWorkday(new Date(year, month, day), settings)) count += 1;
  }
  return count;
}

export function earnedToday(now: Date, settings: WorkCountdownSettings): number {
  if (!settings.salaryEnabled || settings.monthlySalary <= 0 || !isWorkday(now, settings)) return 0;
  const dayWorkdays = workdaysInMonth(now.getFullYear(), now.getMonth(), settings);
  if (dayWorkdays === 0) return 0;
  const start = timeOn(now, settings.workStart).getTime();
  const end = timeOn(now, settings.workEnd).getTime();
  if (end <= start) return 0;
  const elapsed = Math.min(Math.max(now.getTime() - start, 0), end - start);
  return (settings.monthlySalary / dayWorkdays) * (elapsed / (end - start));
}

export function snapshot(now: Date, settings: WorkCountdownSettings): CountdownSnapshot {
  const payday = paydayInfo(now, settings);
  const holiday = settings.holidayEnabled ? holidayInfo(now, settings) : null;
  return {
    secondsToOffWork: secondsToOffWork(now, settings),
    isWorkday: isWorkday(now, settings),
    holidayName: settings.holidayEnabled ? holidayNameOn(dateKey(now)) : null,
    daysToWeekend: daysToWeekend(now, settings),
    daysToPayday: payday.days,
    paydayDate: payday.date,
    daysToHoliday: holiday?.days ?? null,
    nextHoliday: holiday,
    earnedToday: earnedToday(now, settings),
    phase: countdownPhase(now, settings),
  };
}
