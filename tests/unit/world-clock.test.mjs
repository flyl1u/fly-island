import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_WORLD_CLOCKS,
  addWorldClock,
  formatRelativeOffset,
  formatUtcOffset,
  formatZonedTime,
  getDayOffset,
  getRelativeOffsetMinutes,
  getUtcOffsetMinutes,
  getWorldClockReading,
  isDaytimeHour,
  isValidTimeZone,
  moveWorldClock,
  normalizeWorldClockLabel,
  normalizeWorldClocks,
  pinWorldClock,
  removeWorldClock,
  renameWorldClock,
} from "../../src/features/weather/worldClock.ts";
import {
  CURATED_TIME_ZONES_FOR_TEST,
  cityLabelForTimeZone,
  defaultTimeZoneSuggestions,
  searchTimeZones,
} from "../../src/features/weather/timeZones.ts";
import { fitClockWeather, normalizeClockWeatherSettings } from "../../src/features/weather/model.ts";
import { collapsedClockLayout } from "../../src/features/weather/collapsedClockLayout.ts";
import { CLOCK_WEATHER_KEY, loadClockWeatherSettings, saveClockWeatherSettings } from "../../src/features/weather/storage.ts";
import { getExpandedIslandHeight, getWorldClockExpandedHeight } from "../../src/windows/island/expandedHeight.ts";
import { visibleBarPages } from "../../src/features/appearance/barPages.ts";
import { FIRST_LAUNCH_SETTINGS } from "../../src/features/appearance/settingsDefaults.ts";

test("every curated city in timeZones.ts maps to a valid native IANA time zone", () => {
  assert.ok(CURATED_TIME_ZONES_FOR_TEST.length >= 100, `expected >= 100 curated cities, got ${CURATED_TIME_ZONES_FOR_TEST.length}`);
  for (const [tz, zh, en, shortZh, shortEn] of CURATED_TIME_ZONES_FOR_TEST) {
    assert.equal(isValidTimeZone(tz), true, `invalid curated timeZone: ${tz}`);
    assert.ok(zh.trim().length > 0 && en.trim().length > 0, `empty city name for ${tz}`);
    assert.ok([...shortZh].length <= 12 && [...shortEn].length <= 12, `short label too long for ${tz}`);
  }
});

test("city search matches Chinese, English, pinyin, abbreviations, UTC offsets and falls back to all IANA zones", () => {
  const summer = new Date("2026-07-15T12:00:00Z");
  assert.equal(searchTimeZones("纽约", "zh-CN", { now: summer })[0]?.timeZone, "America/New_York");
  assert.equal(searchTimeZones("NY", "en", { now: summer })[0]?.timeZone, "America/New_York");
  assert.equal(searchTimeZones("美东", "zh-CN", { now: summer })[0]?.timeZone, "America/New_York");
  assert.equal(searchTimeZones("硅谷", "zh-CN", { now: summer })[0]?.timeZone, "America/Los_Angeles");
  assert.equal(searchTimeZones("旧金山", "zh-CN", { now: summer })[0]?.name, "旧金山");
  assert.equal(searchTimeZones("洛杉矶", "zh-CN", { now: summer })[0]?.name, "洛杉矶");
  assert.equal(searchTimeZones("dongjing", "zh-CN", { now: summer })[0]?.timeZone, "Asia/Tokyo");
  assert.equal(searchTimeZones("LDN", "en", { now: summer })[0]?.timeZone, "Europe/London");
  assert.equal(searchTimeZones("UTC", "en", { now: summer })[0]?.timeZone, "UTC");
  // Fallback to non-curated IANA zone via Intl.supportedValuesOf('timeZone').
  const fallback = searchTimeZones("Pacific/Chatham", "en", { now: summer });
  assert.equal(fallback[0]?.timeZone, "Pacific/Chatham");
  // UTC offset search matches summer EDT (UTC-4) for New York.
  const utcMinus4 = searchTimeZones("UTC-4", "en", { now: summer });
  assert.ok(utcMinus4.some((item) => item.timeZone === "America/New_York"));
  // Offsets with a leading zero or ":00" find the same top results as the short form.
  for (const [padded, short] of [["UTC+08:00", "UTC+8"], ["+08", "UTC+8"], ["GMT-04:00", "UTC-4"], ["UTC+05:30", "UTC+5:30"]]) {
    const expected = searchTimeZones(short, "en", { now: summer });
    assert.ok(expected.length > 0, short);
    assert.deepEqual(searchTimeZones(padded, "en", { now: summer }), expected, padded);
  }
  // Default suggestions exclude already-added time zones and deduplicate zones.
  const defaults = defaultTimeZoneSuggestions("zh-CN", ["America/New_York"], 6);
  assert.equal(defaults.length, 6);
  assert.ok(defaults.every((item) => item.timeZone !== "America/New_York"));
  assert.equal(cityLabelForTimeZone("Asia/Tokyo", "zh-CN"), "东京");
  assert.equal(cityLabelForTimeZone("Pacific/Chatham", "en"), "Chatham");
});

test("complete UTC offsets match exactly, including zero and fractional hours", () => {
  const now = new Date("2026-01-15T12:00:00Z");
  const search = (query) => searchTimeZones(query, "en", { now, limit: 500 });
  for (const [query, minutes] of [
    ["UTC+08:00", 480], ["GMT-04:00", -240], ["+01:00", 60], ["UTC+05:00", 300],
    ["UTC+00:00", 0], ["GMT-00:00", 0], ["+00", 0], [" gMt+05:45 ", 345], ["-03:30", -210],
  ]) {
    const matches = search(query);
    assert.ok(matches.length > 0, query);
    assert.ok(matches.every(({ timeZone }) => getUtcOffsetMinutes(now, timeZone) === minutes), query);
  }
  // Keep prefix suggestions when the user is still typing the hour.
  assert.ok(search("UTC+5").some(({ timeZone }) => timeZone === "Asia/Kolkata"));
  for (const query of ["UTC+08:60", "GMT-99", "+008", "UTC++08", "+08:0", "-03:30x"]) {
    assert.deepEqual(search(query), [], query);
  }
});

test("DST transitions, day offsets (-1 / 0 / +1), fractional offsets, and daytime checks are accurate", () => {
  // Winter: 2026-01-15 02:30 UTC -> Shanghai 10:30 (same day), New York 21:30 previous day (-1, EST UTC-5),
  // Tokyo 11:30 (+1h), Kolkata 08:00 (-2.5h, UTC+5:30).
  const winter = new Date("2026-01-15T02:30:00Z");
  assert.equal(formatZonedTime(winter, "Asia/Shanghai"), "10:30");
  assert.equal(formatZonedTime(winter, "America/New_York"), "21:30");
  assert.equal(getUtcOffsetMinutes(winter, "America/New_York"), -300);
  assert.equal(getRelativeOffsetMinutes(winter, "America/New_York", "Asia/Shanghai"), -780);
  assert.equal(getDayOffset(winter, "America/New_York", "Asia/Shanghai"), -1);
  assert.equal(formatRelativeOffset(-780, "同本地"), "-13h");
  assert.equal(formatUtcOffset(-300), "UTC-5");

  // Summer DST: 2026-07-15 02:30 UTC -> New York is EDT (UTC-4), -12h from Shanghai.
  const summer = new Date("2026-07-15T02:30:00Z");
  assert.equal(formatZonedTime(summer, "America/New_York"), "22:30");
  assert.equal(getUtcOffsetMinutes(summer, "America/New_York"), -240);
  assert.equal(getRelativeOffsetMinutes(summer, "America/New_York", "Asia/Shanghai"), -720);
  assert.equal(formatRelativeOffset(-720, "同本地"), "-12h");
  assert.equal(formatUtcOffset(-240), "UTC-4");

  // +1 day boundary: 2026-01-15 15:30 UTC -> Shanghai 23:30 (Jan 15), Tokyo 00:30 (Jan 16, +1).
  const nextDay = new Date("2026-01-15T15:30:00Z");
  assert.equal(formatZonedTime(nextDay, "Asia/Tokyo"), "00:30");
  assert.equal(getDayOffset(nextDay, "Asia/Tokyo", "Asia/Shanghai"), 1);
  assert.equal(getDayOffset(nextDay, "Asia/Shanghai", "Asia/Shanghai"), 0);

  // Fractional offsets: Kolkata UTC+5:30 (-2.5h from Shanghai), Kathmandu UTC+5:45 (-2.25h).
  assert.equal(formatUtcOffset(330), "UTC+5:30");
  assert.equal(formatUtcOffset(0), "UTC");
  assert.equal(formatRelativeOffset(getRelativeOffsetMinutes(winter, "Asia/Kolkata", "Asia/Shanghai"), "同本地"), "-2.5h");
  assert.equal(formatRelativeOffset(getRelativeOffsetMinutes(winter, "Asia/Kathmandu", "Asia/Shanghai"), "同本地"), "-2.25h");
  assert.equal(formatRelativeOffset(0, "同本地"), "同本地");

  // Daytime: 06:00-18:59 is daytime, 19:00-05:59 is nighttime.
  assert.equal(isDaytimeHour(5), false);
  assert.equal(isDaytimeHour(6), true);
  assert.equal(isDaytimeHour(18), true);
  assert.equal(isDaytimeHour(19), false);

  const reading = getWorldClockReading({ id: "ny", timeZone: "America/New_York", label: "纽约" }, winter, "Asia/Shanghai");
  assert.equal(reading.time, "21:30");
  assert.equal(reading.dayOffset, -1);
  assert.equal(reading.isDaytime, false);
  assert.equal(reading.utcOffset, "UTC-5");
});

test("storage normalization drops corrupt entries, deduplicates time zones, trims labels to 1-12 chars, and enforces the 5-item cap", () => {
  assert.deepEqual(normalizeWorldClocks(null), []);
  assert.deepEqual(normalizeWorldClocks("bad"), []);
  assert.equal(normalizeWorldClockLabel("  纽约\n美东  "), "纽约 美东");
  assert.equal(normalizeWorldClockLabel("ABCDEFGHIJKLMNOP"), "ABCDEFGHIJKL");
  assert.equal(normalizeWorldClockLabel("   "), "");

  const dirty = [
    { id: "1", timeZone: "America/New_York", label: "  纽约  " },
    { id: "dup-tz", timeZone: "america/new_york", label: "纽约重复" },
    { id: "bad-tz", timeZone: "Mars/Olympus", label: "火星" },
    { id: "bad-label", timeZone: "Europe/London", label: "   " },
    { id: "1", timeZone: "Europe/Paris", label: "重复ID" },
    { id: "2", timeZone: "Europe/London", label: "伦敦超长标签测试一二三四五六七" },
    { id: "3", timeZone: "Asia/Tokyo", label: "东京" },
    { id: "4", timeZone: "Asia/Singapore", label: "新加坡" },
    { id: "5", timeZone: "Australia/Sydney", label: "悉尼" },
    { id: "6", timeZone: "UTC", label: "UTC" },
  ];
  const cleaned = normalizeWorldClocks(dirty);
  assert.equal(cleaned.length, MAX_WORLD_CLOCKS);
  assert.deepEqual(
    cleaned.map((item) => [item.timeZone, item.label]),
    [
      ["America/New_York", "纽约"],
      ["Europe/London", "伦敦超长标签测试一二三四"],
      ["Asia/Tokyo", "东京"],
      ["Asia/Singapore", "新加坡"],
      ["Australia/Sydney", "悉尼"],
    ],
  );

  // Backward compatibility: old stored settings without worldClocks / showSecondaryClock default cleanly.
  const normalized = normalizeClockWeatherSettings({ showClock: true, showWeather: false, location: null });
  assert.deepEqual(normalized.worldClocks, []);
  assert.equal(normalized.showSecondaryClock, true);
  assert.equal(normalizeClockWeatherSettings({ showSecondaryClock: false }).showSecondaryClock, false);
});

test("list operations enforce 5-item cap, dedup, rename, pin, move, remove, and storage persistence", (t) => {
  let list = [];
  for (const [tz, label] of [
    ["America/New_York", "纽约"],
    ["Europe/London", "伦敦"],
    ["Asia/Tokyo", "东京"],
    ["Asia/Singapore", "新加坡"],
    ["Australia/Sydney", "悉尼"],
  ]) {
    const next = addWorldClock(list, tz, label);
    assert.ok(next);
    list = next;
  }
  assert.equal(list.length, 5);
  assert.equal(addWorldClock(list, "UTC", "UTC"), null, "6th item is rejected");
  assert.equal(addWorldClock(list.slice(0, 2), "Europe/London", "LDN"), null, "duplicate time zone is rejected");

  const pinned = pinWorldClock(list, list[2].id);
  assert.equal(pinned[0].timeZone, "Asia/Tokyo");
  const moved = moveWorldClock(pinned, pinned[0].id, 1);
  assert.equal(moved[1].timeZone, "Asia/Tokyo");
  const renamed = renameWorldClock(moved, moved[0].id, "  NYC东岸  ");
  assert.equal(renamed?.[0].label, "NYC东岸");
  assert.equal(renameWorldClock(moved, moved[0].id, "   "), null);
  const removed = removeWorldClock(renamed, renamed[0].id);
  assert.equal(removed.length, 4);

  // Storage round-trip keeps other fields intact.
  const values = new Map([[CLOCK_WEATHER_KEY, JSON.stringify({ showClock: true, showWeather: true, location: null })]]);
  const previous = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => { values.set(key, value); },
    },
  };
  t.after(() => {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  });
  assert.equal(saveClockWeatherSettings({ worldClocks: removed, showSecondaryClock: false }), true);
  const reloaded = loadClockWeatherSettings();
  assert.equal(reloaded.worldClocks.length, 4);
  assert.equal(reloaded.showSecondaryClock, false);
  assert.equal(reloaded.showClock, true);
});

test("fitClockWeather drops secondary clock first, then weather, then primary time", () => {
  // Default 340 width: room = 340 - 36 - 64 = 240; clock(56) + weather(72) + secondary(96) = 224 -> all fit.
  assert.deepEqual(fitClockWeather(340, true, true, 1, true), { clock: true, weather: true, secondaryClock: true });
  // Narrower 280 with weather: room = 180 < 224 -> secondary hides first, clock + weather (128) stay.
  assert.deepEqual(fitClockWeather(280, true, true, 1, true), { clock: true, weather: true, secondaryClock: false });
  // 280 without weather: clock(56) + secondary(96) = 152 <= 180 -> dual clock fits.
  assert.deepEqual(fitClockWeather(280, true, false, 1, true), { clock: true, weather: false, secondaryClock: true });
  // 200 with weather + secondary: room = 100 -> both secondary and weather hide, primary clock(56) stays.
  assert.deepEqual(fitClockWeather(200, true, true, 1, true), { clock: true, weather: false, secondaryClock: false });
  // 150: room = 50 < 56 -> primary clock hides last.
  assert.deepEqual(fitClockWeather(150, true, true, 1, true), { clock: false, weather: false, secondaryClock: false });
  // 120% font scale shrinks available room proportionally.
  assert.deepEqual(fitClockWeather(340, true, true, 1.2, true), { clock: true, weather: true, secondaryClock: false });
  assert.deepEqual(fitClockWeather(390, true, true, 1.2, true), { clock: true, weather: true, secondaryClock: true });
});

test("the default 275px auto range leaves bounded room for weather and a cross-day secondary clock", () => {
  const settings = FIRST_LAUNCH_SETTINGS;
  assert.equal(settings.collapsedAutoWidthMax, 275);
  for (const [timeZone, date, dayOffset] of [
    ["Asia/Tokyo", "2026-01-15T15:30:00Z", 1],
    ["America/New_York", "2026-01-15T02:30:00Z", -1],
  ]) {
    const worldClocks = [{ id: timeZone, timeZone, label: timeZone.split("/")[1] }];
    const preferences = normalizeClockWeatherSettings({ showClock: true, showWeather: true, worldClocks });
    assert.equal(getWorldClockReading(preferences.worldClocks[0], new Date(date), "Asia/Shanghai").dayOffset, dayOffset);
    const layout = collapsedClockLayout(settings, {
      clock: preferences.showClock, weather: preferences.showWeather,
      secondaryClock: preferences.showSecondaryClock && preferences.worldClocks.length > 0,
    });
    assert.equal(layout.range.min, settings.collapsedAutoWidthMin);
    assert.equal(layout.range.max, 395);
    assert.deepEqual(layout.fit, { clock: true, weather: true, secondaryClock: true });
    assert.equal(layout.recommendedWidth, null);
  }

  for (const preferences of [
    normalizeClockWeatherSettings({ worldClocks: [] }),
    normalizeClockWeatherSettings({ worldClocks: [{ id: "tokyo", timeZone: "Asia/Tokyo", label: "Tokyo" }], showSecondaryClock: false }),
  ]) {
    const layout = collapsedClockLayout(settings, {
      clock: true, weather: true, secondaryClock: preferences.showSecondaryClock && preferences.worldClocks.length > 0,
    });
    assert.equal(layout.range.max, 275);
    assert.deepEqual(layout.fit, fitClockWeather(275, true, true));
    assert.equal(layout.recommendedWidth, null);
  }
});

test("a narrow manual or custom auto width uses the same budget for cropping and the settings hint", () => {
  const slots = { clock: true, weather: true, secondaryClock: true };
  const auto = FIRST_LAUNCH_SETTINGS;
  const manual = { ...auto, collapsedAutoWidth: false, collapsedWidth: 260 };
  const customAuto = { ...auto, collapsedAutoWidthMax: 260 };
  for (const settings of [manual, customAuto]) {
    const layout = collapsedClockLayout(settings, slots);
    assert.deepEqual(layout.fit, { clock: true, weather: true, secondaryClock: false });
    assert.equal(layout.range?.max, settings.collapsedAutoWidth ? 260 : undefined);
    const wider = settings.collapsedAutoWidth
      ? { ...settings, collapsedAutoWidthMax: layout.recommendedWidth }
      : { ...settings, collapsedWidth: layout.recommendedWidth };
    assert.deepEqual(collapsedClockLayout(wider, slots).fit, { clock: true, weather: true, secondaryClock: true });
  }
  assert.deepEqual(collapsedClockLayout({ ...manual, collapsedWidth: 180 }, slots).fit,
    { clock: true, weather: false, secondaryClock: false });
  assert.deepEqual(collapsedClockLayout({ ...manual, collapsedWidth: 160, islandFontPercent: 120 }, slots).fit,
    { clock: false, weather: false, secondaryClock: false });
  const lyrics = collapsedClockLayout(auto, { ...slots, preferredWidth: 250 });
  assert.equal(lyrics.preferredWidth, 370);
  assert.equal(lyrics.fit.secondaryClock, true);
});

test("world clock expanded height scales with item count and font scale, and bar fallback follows slim-bar rules", () => {
  assert.ok(getWorldClockExpandedHeight(0) < getWorldClockExpandedHeight(3));
  assert.ok(getWorldClockExpandedHeight(1) < getWorldClockExpandedHeight(2));
  assert.ok(getWorldClockExpandedHeight(5, 1.2) > getWorldClockExpandedHeight(5, 1));
  const clamped = getExpandedIslandHeight({
    page: "worldClock", todoPageMode: "today", todos: [], hasMediaCommandError: false, messageSource: "qq",
    isReadingMail: false, maxPanelHeight: 300, clipboardVisibleRows: 4, agentVisibleRows: 2, agentUsageLines: 0,
    worldClockCount: 5,
  });
  assert.equal(clamped, 300);

  const barState = {
    available: { todo: true, worldClock: true },
    translationShortcutAvailable: true,
    shelfCount: 0,
    battery: null,
    collapsedWeatherVisible: true,
    collapsedClockVisible: true,
  };
  assert.deepEqual(visibleBarPages(FIRST_LAUNCH_SETTINGS, barState), ["todo"]);
  assert.deepEqual(visibleBarPages(FIRST_LAUNCH_SETTINGS, { ...barState, collapsedClockVisible: false }), ["todo", "worldClock"]);
  assert.deepEqual(visibleBarPages({ ...FIRST_LAUNCH_SETTINGS, worldClockShowInBar: true }, barState), ["todo", "worldClock"]);
});
