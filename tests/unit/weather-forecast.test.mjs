import test from "node:test";
import assert from "node:assert/strict";
import { TRANSLATIONS } from "../../src/i18n/index.ts";
import {
  adviceLevel, adviceNotes, cacheFromAnswer, feelsLikeDiffers, colderOrWarmer, createRainAlertState, dayLabel, nextRain, normalizeForecast,
  normalizeForecastCache, takeRainAlert, uvLevel, FORECAST_REFRESH_MS,
} from "../../src/features/weather/forecast.ts";

const hour = (time, probability, precipitation, code) => ({ time, probability, precipitation, code });
const day = (date, patch = {}) => ({
  date, code: 3, max: 4, min: -4, feelsMax: 1, feelsMin: -8, precipitationProbability: 10,
  precipitationSum: 0, windMax: 8, uvMax: 1.2, sunrise: `${date}T07:07`, sunset: `${date}T16:39`, ...patch,
});
const sample = () => ({
  utcOffsetSeconds: 28_800,
  current: { temperature: -3.4, feelsLike: -9.1, humidity: 42, windSpeed: 18, code: 71 },
  hourly: [hour("2026-12-05T08:00", 10, 0, 3), hour("2026-12-05T09:00", 70, 0.4, 61)],
  daily: [day("2026-12-05"), day("2026-12-06", { feelsMax: -6, feelsMin: -14 })],
});

test("a forecast is trusted only when every field the page draws is usable", () => {
  const good = normalizeForecast(sample());
  assert.equal(good.daily.length, 2);
  assert.equal(good.current.humidity, 42);
  assert.equal(good.hourly[1].probability, 70);
  for (const patch of [
    { current: { ...sample().current, temperature: "cold" } },
    { current: { ...sample().current, humidity: 140 } },
    { hourly: [{ time: "tomorrow", probability: 10, precipitation: 0, code: 3 }] },
    { hourly: [{ ...sample().hourly[0], probability: 180 }] },
    { daily: [] },
    { daily: [day("2026-12-05", { max: 999 })] },
    { daily: [day("2026/12/05")] },
  ]) assert.equal(normalizeForecast({ ...sample(), ...patch }), null);
  for (const value of [null, undefined, "bad", [], {}]) assert.equal(normalizeForecast(value), null);
});
test("the cached outlook carries its place and time so a moved city never shows old days", () => {
  const cache = normalizeForecastCache({ latitude: 39.9, longitude: 119.6, fetchedAt: 1000, forecast: sample() });
  assert.equal(cache.forecast.daily.length, 2);
  assert.equal(normalizeForecastCache({ latitude: 39.9, longitude: 119.6, fetchedAt: 0, forecast: sample() }), null);
  assert.equal(normalizeForecastCache({ latitude: 120, longitude: 119.6, fetchedAt: 1000, forecast: sample() }), null);
  assert.equal(normalizeForecastCache({ latitude: 39.9, longitude: 119.6, fetchedAt: 1000, forecast: { daily: [] } }), null);
  assert.equal(FORECAST_REFRESH_MS, 30 * 60_000);
});
test("the command's own answer is read as the outlook, not as an entry already wrapped round it", () => {
  // The page broke once because the answer was spread over the entry instead of put in `forecast`.
  const cache = cacheFromAnswer(sample(), 39.9, 119.6, 1000);
  assert.equal(cache.forecast.daily.length, 2);
  assert.equal(cache.latitude, 39.9);
  assert.equal(cacheFromAnswer(null, 39.9, 119.6, 1000), null);
});
test("rain is announced only inside the two-hour lookahead, and only once per spell", () => {
  const at = Date.parse("2026-12-05T00:10Z");
  const offset = 28_800;
  const hours = [hour("2026-12-05T09:00", 70, 0.4, 61), hour("2026-12-05T10:00", 80, 0.2, 61)];
  const rain = nextRain(hours, at, offset);
  assert.equal(rain.minutes, 50);
  assert.equal(rain.start, Date.parse("2026-12-05T01:00Z"));
  // Beyond the lookahead, too unlikely, or not actually wet: no line on the island.
  assert.equal(nextRain([hour("2026-12-05T11:30", 90, 1, 61)], at, offset), null);
  assert.equal(nextRain([hour("2026-12-05T09:00", 40, 0.4, 61)], at, offset), null);
  assert.equal(nextRain([hour("2026-12-05T09:00", 90, 0, 3)], at, offset), null);
  // Cloudy means cloudy, however high its probability happens to be.
  assert.equal(nextRain([hour("2026-12-05T09:00", 90, 0.5, 3)], at, offset), null);

  const state = createRainAlertState();
  assert.deepEqual(takeRainAlert(state, hours, at, offset), { minutes: 50, condition: "rain" });
  assert.equal(takeRainAlert(state, hours.slice(1), at + 60 * 60_000, offset), null);
  assert.deepEqual(takeRainAlert(state, [hour("2026-12-05T12:00", 90, 1, 61)], Date.parse("2026-12-05T03:10Z"), offset),
    { minutes: 50, condition: "rain" });
});
test("what to wear follows how the day feels, with the swing, rain and wind beside it", () => {
  assert.equal(adviceLevel(day("2026-12-05", { feelsMax: 33, feelsMin: 27 })), "hot");
  assert.equal(adviceLevel(day("2026-12-05", { feelsMax: 20, feelsMin: 18 })), "mild");
  assert.equal(adviceLevel(day("2026-12-05", { feelsMax: -10, feelsMin: -20 })), "arctic");
  assert.deepEqual(adviceNotes(day("2026-12-05", { feelsMax: 2, feelsMin: -9 })), ["spread"]);
  assert.deepEqual(adviceNotes(day("2026-12-05", { feelsMax: -1, feelsMin: -2, precipitationProbability: 70, windMax: 34 })), ["umbrella", "windy"]);
  assert.deepEqual(adviceNotes(day("2026-12-05", { feelsMax: 2, feelsMin: -2 })), []);
  assert.equal(uvLevel(1), "low");
  assert.equal(uvLevel(4), "moderate");
  assert.equal(uvLevel(7), "high");
  assert.equal(uvLevel(9), "veryHigh");
});
test("feels-like is shown only when it reads at least two degrees off the temperature", () => {
  assert.equal(feelsLikeDiffers(21, 21.4), false);
  assert.equal(feelsLikeDiffers(21.2, 19.6), false);
  assert.equal(feelsLikeDiffers(-3.4, -9.1), true);
  assert.equal(feelsLikeDiffers(25, 27), true);
});
test("the swing note never repeats the jacket the clothing line already asks for", () => {
  const garments = { "zh-CN": "外套", en: "jacket", es: "chaqueta", ja: "上着", ko: "겉옷" };
  for (const [locale, garment] of Object.entries(garments)) {
    const { clothing, clothingNotes } = TRANSLATIONS[locale].forecast;
    assert.ok(clothing.mild.toLowerCase().includes(garment), `${locale} mild advice names the jacket`);
    assert.ok(!clothingNotes.spread.toLowerCase().includes(garment), `${locale} swing note does not repeat it`);
  }
});
test("a real drop or rise tomorrow is called out; a small one is not", () => {
  assert.deepEqual(colderOrWarmer([day("2026-12-05"), day("2026-12-06", { feelsMax: -6, feelsMin: -14 })]), { delta: 6, warmer: false });
  assert.deepEqual(colderOrWarmer([day("2026-12-05"), day("2026-12-06", { feelsMax: 8, feelsMin: 0 })]), { delta: 8, warmer: true });
  assert.equal(colderOrWarmer([day("2026-12-05"), day("2026-12-06", { feelsMax: 2, feelsMin: -7 })]), null);
  assert.equal(colderOrWarmer([day("2026-12-05")]), null);
});
test("listed days are named today, tomorrow and then a weekday in the interface language", () => {
  assert.equal(dayLabel("2026-12-05", 0, "zh-CN").relative, "today");
  assert.equal(dayLabel("2026-12-06", 1, "zh-CN").relative, "tomorrow");
  assert.equal(dayLabel("2026-12-07", 2, "zh-CN").relative, null);
  assert.equal(dayLabel("2026-12-07", 2, "zh-CN").monthDay, "12/07");
  assert.equal(dayLabel("2026-12-07", 2, "zh-CN").weekday, "周一");
  assert.equal(dayLabel("2026-12-07", 2, "en").weekday.length > 0, true);
});
