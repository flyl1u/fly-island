import { readJson, writeJson } from "../../lib/storage.ts";
import { clamp } from "../../utils/number.ts";
import type { WorkCountdownSettings, WorkdayMode } from "./types.ts";

export type PaydayAdjust = WorkCountdownSettings["paydayAdjust"];

export const OFF_WORK_COUNTDOWN_KEY = "fly-island-off-work-countdown";

export const DEFAULT_WORK_COUNTDOWN_SETTINGS: WorkCountdownSettings = {
  workStart: "09:00",
  workEnd: "18:00",
  lunchEnabled: false,
  lunchStart: "12:00",
  workdayMode: "double",
  bigWeekAnchor: "2026-01-05",
  payday: 10,
  paydayAdjust: "none",
  showCountdown: true,
  salaryEnabled: false,
  monthlySalary: 0,
  earnedFontSize: 11.5,
  holidayEnabled: true,
  customHolidays: [],
  customWorkdays: [],
};

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const MODES: readonly WorkdayMode[] = ["double", "single", "alternate"];
const EARNED_FONT_MIN = 11.5;
const EARNED_FONT_MAX = 22;

function text(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function dateList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is string => typeof item === "string" && DATE_PATTERN.test(item)))];
}

function earnedFontSize(value: unknown): number {
  // The previous build stored named sizes; carry them over to their pixel values.
  const migrated = value === "small" ? 11.5 : value === "medium" ? 14 : value === "large" ? 17 : value;
  if (typeof migrated !== "number" || !Number.isFinite(migrated)) return DEFAULT_WORK_COUNTDOWN_SETTINGS.earnedFontSize;
  return Math.round(clamp(migrated, EARNED_FONT_MIN, EARNED_FONT_MAX) * 2) / 2;
}

export function normalizeWorkCountdownSettings(value: unknown): WorkCountdownSettings {
  if (value === null || typeof value !== "object") return { ...DEFAULT_WORK_COUNTDOWN_SETTINGS };
  const raw = value as Record<string, unknown>;
  const mode = MODES.find((candidate) => candidate === raw.workdayMode) ?? DEFAULT_WORK_COUNTDOWN_SETTINGS.workdayMode;
  const payday = typeof raw.payday === "number" && Number.isInteger(raw.payday) && raw.payday >= 1 && raw.payday <= 31
    ? raw.payday
    : DEFAULT_WORK_COUNTDOWN_SETTINGS.payday;
  const salary = typeof raw.monthlySalary === "number" && Number.isFinite(raw.monthlySalary) && raw.monthlySalary >= 0
    ? raw.monthlySalary
    : 0;
  const adjust: PaydayAdjust = raw.paydayAdjust === "previous" || raw.paydayAdjust === "next"
    ? raw.paydayAdjust
    : raw.paydayShift === true ? "previous" : "none";
  return {
    workStart: TIME_PATTERN.test(text(raw.workStart, "")) ? raw.workStart as string : DEFAULT_WORK_COUNTDOWN_SETTINGS.workStart,
    workEnd: TIME_PATTERN.test(text(raw.workEnd, "")) ? raw.workEnd as string : DEFAULT_WORK_COUNTDOWN_SETTINGS.workEnd,
    lunchEnabled: raw.lunchEnabled === true,
    lunchStart: TIME_PATTERN.test(text(raw.lunchStart, "")) ? raw.lunchStart as string : DEFAULT_WORK_COUNTDOWN_SETTINGS.lunchStart,
    workdayMode: mode,
    bigWeekAnchor: DATE_PATTERN.test(text(raw.bigWeekAnchor, "")) ? raw.bigWeekAnchor as string : DEFAULT_WORK_COUNTDOWN_SETTINGS.bigWeekAnchor,
    payday,
    paydayAdjust: adjust,
    showCountdown: raw.showCountdown !== false,
    salaryEnabled: raw.salaryEnabled === true,
    monthlySalary: salary,
    earnedFontSize: earnedFontSize(raw.earnedFontSize),
    holidayEnabled: raw.holidayEnabled !== false,
    customHolidays: dateList(raw.customHolidays),
    customWorkdays: dateList(raw.customWorkdays),
  };
}

export function loadWorkCountdownSettings(): WorkCountdownSettings {
  return normalizeWorkCountdownSettings(readJson(OFF_WORK_COUNTDOWN_KEY));
}

export function saveWorkCountdownSettings(settings: WorkCountdownSettings): boolean {
  return writeJson(OFF_WORK_COUNTDOWN_KEY, settings);
}
