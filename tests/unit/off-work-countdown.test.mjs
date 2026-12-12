import assert from "node:assert/strict";
import test from "node:test";
import {
  countdownDeadline, countdownPhase, dateKey, daysToWeekend, earnedToday, holidayInfo, isWorkday,
  lunchDeadline, nextWorkStart, paydayInfo, secondsToOffWork, snapshot,
} from "../../src/features/off-work-countdown/schedule.ts";
import { DEFAULT_WORK_COUNTDOWN_SETTINGS, normalizeWorkCountdownSettings } from "../../src/features/off-work-countdown/storage.ts";

const base = { ...DEFAULT_WORK_COUNTDOWN_SETTINGS };

test("双休只在工作日上班，周末休息", () => {
  assert.equal(isWorkday(new Date(2026, 0, 5), base), true);
  assert.equal(isWorkday(new Date(2026, 0, 10), base), false);
  assert.equal(isWorkday(new Date(2026, 0, 11), base), false);
  assert.equal(daysToWeekend(new Date(2026, 0, 5), base), 5);
  assert.equal(daysToWeekend(new Date(2026, 0, 10), base), 0);
});

test("单休周六上班，大小周按锚点周交替", () => {
  const single = { ...base, workdayMode: "single" };
  assert.equal(isWorkday(new Date(2026, 0, 10), single), true);
  assert.equal(isWorkday(new Date(2026, 0, 11), single), false);
  const alternate = { ...base, workdayMode: "alternate", bigWeekAnchor: "2026-01-05" };
  assert.equal(isWorkday(new Date(2026, 0, 10), alternate), false);
  assert.equal(isWorkday(new Date(2026, 0, 12), alternate), true);
  assert.equal(isWorkday(new Date(2026, 0, 17), alternate), true);
  assert.equal(isWorkday(new Date(2026, 0, 24), alternate), false);
});

test("内置节假日与调休，用户手动条目优先级最高", () => {
  assert.equal(isWorkday(new Date(2026, 9, 1), base), false);
  assert.equal(isWorkday(new Date(2026, 0, 4), base), true);
  assert.equal(isWorkday(new Date(2026, 0, 5), { ...base, customHolidays: ["2026-01-05"] }), false);
  assert.equal(isWorkday(new Date(2026, 0, 10), { ...base, customWorkdays: ["2026-01-10"] }), true);
  const holiday = holidayInfo(new Date(2026, 9, 1), base);
  assert.equal(holiday?.name, "nationalDay");
  assert.equal(holiday?.days, 0);
  assert.equal(holidayInfo(new Date(2026, 8, 8), base)?.date, "2026-09-25");
});

test("发薪日倒计时按自然日计算，可提前到工作日", () => {
  const payday = paydayInfo(new Date(2026, 10, 20), { ...base, payday: 10 });
  assert.equal(payday.date, "2026-12-10");
  assert.equal(payday.days, 20);
  assert.equal(paydayInfo(new Date(2026, 10, 10), { ...base, payday: 10 }).days, 0);
  // 2026-12-12 是周六：不调整用固定日期，提前落到 11 号周五，延后落到 14 号周一。
  assert.equal(paydayInfo(new Date(2026, 10, 20), { ...base, payday: 12 }).date, "2026-12-12");
  assert.equal(paydayInfo(new Date(2026, 10, 20), { ...base, payday: 12, paydayAdjust: "previous" }).date, "2026-12-11");
  assert.equal(paydayInfo(new Date(2026, 10, 20), { ...base, payday: 12, paydayAdjust: "next" }).date, "2026-12-14");
});

test("月底发薪遇周末顺延，跨月后仍倒计时到实际发薪日", () => {
  const settings = { ...base, payday: 31, paydayAdjust: "next" };
  // 1 月 31 日是周六，顺延至 2 月 2 日周一。
  assert.deepEqual(paydayInfo(new Date(2026, 1, 1), settings), { days: 1, date: "2026-02-02" });
  assert.deepEqual(paydayInfo(new Date(2026, 1, 2, 18), settings), { days: 0, date: "2026-02-02" });
});

test("下月发薪日提前到本月，发放后不再显示过期日期", () => {
  const settings = { ...base, payday: 1, paydayAdjust: "previous" };
  // 11 月 1 日是周日，提前至 10 月 30 日周五。
  assert.deepEqual(paydayInfo(new Date(2026, 9, 30, 18), settings), { days: 0, date: "2026-10-30" });
  assert.deepEqual(paydayInfo(new Date(2026, 9, 31), settings), { days: 31, date: "2026-12-01" });
});

test("下班倒计时只在当天工作时间里走，休息日为 0", () => {
  assert.equal(secondsToOffWork(new Date(2026, 0, 5, 10, 0), base), 8 * 3600);
  assert.equal(secondsToOffWork(new Date(2026, 0, 5, 19, 0), base), 0);
  assert.equal(secondsToOffWork(new Date(2026, 0, 10, 10, 0), base), 0);
  const value = snapshot(new Date(2026, 0, 5, 10, 0), { ...base, salaryEnabled: true, monthlySalary: 21750 });
  assert.equal(value.isWorkday, true);
  assert.ok(value.earnedToday > 0);
  assert.equal(snapshot(new Date(2026, 0, 10, 10, 0), base).earnedToday, 0);
});

test("今日收入按当月工作日数与已工作时长折算", () => {
  const settings = { ...base, salaryEnabled: true, monthlySalary: 22000 };
  const noon = earnedToday(new Date(2026, 0, 5, 13, 0), settings);
  const evening = earnedToday(new Date(2026, 0, 5, 18, 0), settings);
  assert.ok(noon > 0);
  assert.ok(noon < evening);
  assert.equal(earnedToday(new Date(2026, 0, 5, 8, 0), settings), 0);
  assert.equal(earnedToday(new Date(2026, 0, 5, 13, 0), { ...settings, salaryEnabled: false }), 0);
});

test("午休倒计时只在开关开启、工作日且午休前生效", () => {
  const lunch = { ...base, lunchEnabled: true, lunchStart: "12:00" };
  assert.equal(lunchDeadline(new Date(2026, 0, 5, 10, 0), lunch), new Date(2026, 0, 5, 12, 0).getTime());
  assert.equal(lunchDeadline(new Date(2026, 0, 5, 13, 0), lunch), null);
  assert.equal(lunchDeadline(new Date(2026, 0, 10, 10, 0), lunch), null);
  assert.equal(lunchDeadline(new Date(2026, 0, 5, 10, 0), base), null);
  assert.equal(countdownPhase(new Date(2026, 0, 5, 10, 0), lunch), "lunch");
  assert.equal(countdownPhase(new Date(2026, 0, 5, 13, 0), lunch), "work");
  assert.equal(countdownPhase(new Date(2026, 0, 5, 19, 0), lunch), "afterWork");
  assert.equal(countdownPhase(new Date(2026, 0, 10, 10, 0), lunch), "rest");
  assert.equal(countdownDeadline(new Date(2026, 0, 5, 10, 0), lunch, "lunch"), new Date(2026, 0, 5, 12, 0).getTime());
});

test("下班后与休息日的倒计时目标为下次上班", () => {
  // 2026-01-09 是周五：下班后到周一早上；周六同样到周一早上。
  assert.equal(nextWorkStart(new Date(2026, 0, 9, 19, 0), base), new Date(2026, 0, 12, 9, 0).getTime());
  assert.equal(nextWorkStart(new Date(2026, 0, 10, 10, 0), base), new Date(2026, 0, 12, 9, 0).getTime());
  assert.equal(nextWorkStart(new Date(2026, 0, 5, 10, 0), base), new Date(2026, 0, 6, 9, 0).getTime());
  const extraHoliday = { ...base, customHolidays: ["2026-01-05", "2026-01-06"] };
  assert.equal(nextWorkStart(new Date(2026, 0, 5, 10, 0), extraHoliday), new Date(2026, 0, 7, 9, 0).getTime());
  assert.equal(countdownDeadline(new Date(2026, 0, 5, 19, 0), base, "afterWork"), new Date(2026, 0, 6, 9, 0).getTime());
  assert.equal(countdownDeadline(new Date(2026, 0, 10, 10, 0), base, "rest"), new Date(2026, 0, 12, 9, 0).getTime());
});

test("设置读取容忍坏数据并给出默认值", () => {
  assert.equal(dateKey(new Date(2026, 0, 5)), "2026-01-05");
  const restored = normalizeWorkCountdownSettings({
    workStart: "bad", workEnd: "08:30", workdayMode: "other", payday: 99,
    salaryEnabled: "yes", monthlySalary: -5, customHolidays: ["nope", "2026-01-06"],
    showCountdown: "false", paydayAdjust: "later",
  });
  assert.equal(restored.workStart, "09:00");
  assert.equal(restored.workEnd, "08:30");
  assert.equal(restored.workdayMode, "double");
  assert.equal(restored.payday, 10);
  assert.equal(restored.salaryEnabled, false);
  assert.equal(restored.monthlySalary, 0);
  assert.equal(restored.showCountdown, true);
  assert.equal(restored.paydayAdjust, "none");
  assert.equal(restored.lunchEnabled, false);
  assert.equal(restored.lunchStart, "12:00");
  assert.equal(restored.earnedFontSize, 11.5);
  // Old boolean setting migrates to "earlier" rather than being dropped.
  assert.equal(normalizeWorkCountdownSettings({ paydayShift: true }).paydayAdjust, "previous");
  assert.deepEqual(restored.customHolidays, ["2026-01-06"]);
  assert.deepEqual(normalizeWorkCountdownSettings(null), DEFAULT_WORK_COUNTDOWN_SETTINGS);
  const lunch = normalizeWorkCountdownSettings({ lunchEnabled: true, lunchStart: "bad", earnedFontSize: "huge" });
  assert.equal(lunch.lunchEnabled, true);
  assert.equal(lunch.lunchStart, "12:00");
  assert.equal(lunch.earnedFontSize, 11.5);
  // Numbers clamp to 11.5–22 on 0.5 steps; non-numbers fall back to the default.
  assert.equal(normalizeWorkCountdownSettings({ earnedFontSize: 30 }).earnedFontSize, 22);
  assert.equal(normalizeWorkCountdownSettings({ earnedFontSize: -5 }).earnedFontSize, 11.5);
  assert.equal(normalizeWorkCountdownSettings({ earnedFontSize: 13.3 }).earnedFontSize, 13.5);
});
