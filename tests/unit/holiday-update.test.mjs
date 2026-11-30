import assert from "node:assert/strict";
import test from "node:test";
import { parseHolidayJson, parseHolidayResponses } from "../../src/features/off-work-countdown/holidayUpdate.ts";
import { normalizeHolidayOverrides } from "../../src/features/todos/calendar-marks/holidayOverrides.ts";
import { coveredYears, holidayOn, setHolidayOverrides, yearPlan } from "../../src/features/todos/calendar-marks/holidays.ts";

const payload = (year, days) => JSON.stringify({ year, days });

test("连续放假日合并成区间，调休上班日单独记录", () => {
  const plan = parseHolidayJson(payload(2028, [
    { name: "元旦", date: "2028-01-01", isOffDay: true },
    { name: "元旦", date: "2028-01-02", isOffDay: true },
    { name: "春节", date: "2028-01-29", isOffDay: false },
    { name: "春节", date: "2028-02-01", isOffDay: true },
  ]), 2028);
  assert.deepEqual(plan, {
    breaks: [
      { name: "newYear", from: "2028-01-01", to: "2028-01-02" },
      { name: "springFestival", from: "2028-02-01" },
    ],
    workdays: ["2028-01-29"],
  });
});

test("假期名未知时保留原名，坏数据返回 null", () => {
  const plan = parseHolidayJson(payload(2028, [{ name: "私人假期", date: "2028-05-01", isOffDay: true }]), 2028);
  assert.equal(plan?.breaks[0]?.name, "私人假期");
  assert.equal(parseHolidayJson(payload(2027, [{ name: "元旦", date: "2028-01-01", isOffDay: true }]), 2028), null);
  assert.equal(parseHolidayJson(payload(2028, [{ name: "元旦", date: "bad", isOffDay: true }]), 2028), null);
  assert.equal(parseHolidayJson(payload(2028, [{ name: "元旦", date: "2028-01-01", isOffDay: "yes" }]), 2028), null);
  assert.equal(parseHolidayJson("not json", 2028), null);
});

test("逐年份解析，年份不匹配的响应被丢弃", () => {
  const parsed = parseHolidayResponses({
    "2028": payload(2028, [{ name: "元旦", date: "2028-01-01", isOffDay: true }]),
    "2029": payload(2028, [{ name: "元旦", date: "2028-01-01", isOffDay: true }]),
  });
  assert.deepEqual(Object.keys(parsed), ["2028"]);
});

test("覆盖数据经过校验后注入共享节假日表", () => {
  const plan = { breaks: [{ name: "newYear", from: "2028-01-01", to: "2028-01-02" }], workdays: ["2028-01-29"] };
  const overrides = normalizeHolidayOverrides({ "2028": plan, bad: plan, "2050": { breaks: "no" } });
  assert.deepEqual(Object.keys(overrides), ["2028"]);
  setHolidayOverrides(overrides);
  assert.equal(holidayOn("2028-01-01")?.name, "newYear");
  assert.equal(holidayOn("2028-01-02")?.name, null);
  assert.equal(holidayOn("2028-01-29")?.kind, "work");
  assert.equal(yearPlan(2028)?.workdays[0], "2028-01-29");
  assert.ok(coveredYears().includes(2028));
  setHolidayOverrides({});
  assert.equal(holidayOn("2028-01-01"), undefined);
});
