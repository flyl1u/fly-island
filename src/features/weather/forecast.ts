import { weatherCondition, type WeatherCondition } from "./model.ts";

/**
 * Rust: weather/forecast.rs WeatherNow / ForecastHour / ForecastDay / WeatherForecast
 * (camelCase; times are the city's local wall clock, `2026-12-05T14:00` and `2026-12-05`).
 */
export type ForecastNow = { temperature: number; feelsLike: number; humidity: number; windSpeed: number; code: number };
export type ForecastHour = { time: string; probability: number; precipitation: number; code: number };
export type ForecastDay = {
  date: string; code: number; max: number; min: number; feelsMax: number; feelsMin: number;
  precipitationProbability: number; precipitationSum: number; windMax: number; uvMax: number;
  sunrise: string; sunset: string;
};
export type WeatherForecast = { current: ForecastNow; hourly: ForecastHour[]; daily: ForecastDay[] };

export const FORECAST_REFRESH_MS = 30 * 60_000;
/** Rain is only announced this far ahead; further out the outlook is a hint, not a plan. */
export const RAIN_LOOKAHEAD_MS = 2 * 60 * 60_000;
export const RAIN_PROBABILITY = 60;
export const RAIN_AMOUNT_MM = 0.05;
export const RAIN_ALERT_MS = 12_000;
/** The days the page lists: today and the next fourteen. */
export const FORECAST_DAYS = 15;

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function finite(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const HOUR = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const code = (value: unknown) => typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 255 ? value : null;

function now(value: unknown): ForecastNow | null {
  const item = record(value);
  if (!finite(item.temperature, -100, 100) || !finite(item.feelsLike, -100, 100)
    || !finite(item.humidity, 0, 100) || !finite(item.windSpeed, 0, 500) || code(item.code) === null) return null;
  return {
    temperature: item.temperature, feelsLike: item.feelsLike, humidity: item.humidity,
    windSpeed: item.windSpeed, code: item.code as number,
  };
}

function hour(value: unknown): ForecastHour | null {
  const item = record(value);
  if (typeof item.time !== "string" || !HOUR.test(item.time)
    || !finite(item.probability, 0, 100) || !finite(item.precipitation, 0, 500) || code(item.code) === null) return null;
  return { time: item.time, probability: item.probability, precipitation: item.precipitation, code: item.code as number };
}

function day(value: unknown): ForecastDay | null {
  const item = record(value);
  const sunrise = typeof item.sunrise === "string" && HOUR.test(item.sunrise) ? item.sunrise : "";
  const sunset = typeof item.sunset === "string" && HOUR.test(item.sunset) ? item.sunset : "";
  if (typeof item.date !== "string" || !DAY.test(item.date)
    || !finite(item.max, -100, 100) || !finite(item.min, -100, 100)
    || !finite(item.feelsMax, -100, 100) || !finite(item.feelsMin, -100, 100)
    || !finite(item.precipitationProbability, 0, 100) || !finite(item.precipitationSum, 0, 500)
    || !finite(item.windMax, 0, 500) || !finite(item.uvMax, 0, 30) || code(item.code) === null) return null;
  return {
    date: item.date, code: item.code as number, max: item.max, min: item.min,
    feelsMax: item.feelsMax, feelsMin: item.feelsMin,
    precipitationProbability: item.precipitationProbability, precipitationSum: item.precipitationSum,
    windMax: item.windMax, uvMax: item.uvMax, sunrise, sunset,
  };
}

/** The IPC answer or a cached copy, or null when it cannot be trusted to render. */
export function normalizeForecast(value: unknown): WeatherForecast | null {
  const item = record(value);
  const current = now(item.current);
  const hourly = Array.isArray(item.hourly) ? item.hourly.map(hour) : [];
  const daily = Array.isArray(item.daily) ? item.daily.map(day) : [];
  if (!current || !hourly.every((entry): entry is ForecastHour => entry !== null)
    || !daily.every((entry): entry is ForecastDay => entry !== null) || daily.length === 0) return null;
  return { current, hourly, daily: daily.slice(0, FORECAST_DAYS) };
}

/** `2026-12-05T14:00` as the city's wall clock; the island and the city are normally the same zone. */
export function localTime(time: string): Date | null {
  const parsed = new Date(time);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function dayDate(date: string): Date | null {
  const parsed = localTime(`${date}T00:00`);
  return parsed;
}

export type RainAlert = { minutes: number; condition: WeatherCondition };

/**
 * The first wet hour within the lookahead, as the minutes until it starts. `{ notified: key }`
 * remembers which hour was announced so the same spell is not announced again every refresh.
 */
export function nextRain(hours: readonly ForecastHour[], at: number): (RainAlert & { key: string }) | null {
  for (const hour of hours) {
    const start = localTime(hour.time);
    if (!start) continue;
    const wait = start.getTime() - at;
    // An hour already under way is reported by the current reading, not announced as news.
    if (wait < -5 * 60_000) continue;
    if (wait > RAIN_LOOKAHEAD_MS) break;
    if (hour.probability < RAIN_PROBABILITY || hour.precipitation < RAIN_AMOUNT_MM) continue;
    const condition = weatherCondition(hour.code);
    if (condition === "clear" || condition === "partlyCloudy" || condition === "cloudy"
      || condition === "fog" || condition === "unknown") continue;
    return { minutes: Math.max(0, Math.round(wait / 60_000)), condition, key: hour.time };
  }
  return null;
}

export type RainAlertState = { notified: string | null };
export function createRainAlertState(): RainAlertState {
  return { notified: null };
}
/** The alert to show now, once per wet spell. */
export function takeRainAlert(state: RainAlertState, hours: readonly ForecastHour[], at: number): RainAlert | null {
  const rain = nextRain(hours, at);
  if (!rain || rain.key === state.notified) return null;
  state.notified = rain.key;
  return { minutes: rain.minutes, condition: rain.condition };
}

export function colderOrWarmer(days: readonly ForecastDay[]): { delta: number; warmer: boolean } | null {
  const [today, tomorrow] = days;
  if (!today || !tomorrow) return null;
  const average = (entry: ForecastDay) => (entry.feelsMax + entry.feelsMin) / 2;
  const delta = Math.round(average(tomorrow) - average(today));
  // Below a few degrees a "warmer tomorrow" line is noise, not advice.
  return Math.abs(delta) >= 4 ? { delta: Math.abs(delta), warmer: delta > 0 } : null;
}

export type AdviceLevel = "hot" | "warm" | "mild" | "cool" | "cold" | "freezing" | "arctic";

/** What to wear, from how the day feels rather than its high: wind and damp change that. */
export function adviceLevel(day: ForecastDay): AdviceLevel {
  const average = (day.feelsMax + day.feelsMin) / 2;
  if (average >= 28) return "hot";
  if (average >= 23) return "warm";
  if (average >= 17) return "mild";
  if (average >= 11) return "cool";
  if (average >= 4) return "cold";
  if (average >= -6) return "freezing";
  return "arctic";
}

/** The reminders that go beside the level: a wide swing, rain, or wind. */
export function adviceNotes(day: ForecastDay): ("spread" | "umbrella" | "windy")[] {
  const notes: ("spread" | "umbrella" | "windy")[] = [];
  if (day.feelsMax - day.feelsMin >= 9) notes.push("spread");
  if (day.precipitationProbability >= RAIN_PROBABILITY) notes.push("umbrella");
  if (day.windMax >= 30) notes.push("windy");
  return notes;
}

export function uvLevel(uvMax: number): "low" | "moderate" | "high" | "veryHigh" {
  if (uvMax < 3) return "low";
  if (uvMax < 6) return "moderate";
  if (uvMax < 8) return "high";
  return "veryHigh";
}

/** A short label for a listed day: today, tomorrow, then its weekday. */
export function dayLabel(date: string, index: number, localeTag: string): { relative: "today" | "tomorrow" | null; weekday: string; monthDay: string } {
  const parsed = dayDate(date);
  return {
    relative: index === 0 ? "today" : index === 1 ? "tomorrow" : null,
    weekday: parsed ? new Intl.DateTimeFormat(localeTag, { weekday: "short" }).format(parsed) : "",
    monthDay: date.slice(5).replace("-", "/"),
  };
}

/** `07:07` from `2026-12-05T07:07`. */
export function clockTime(time: string): string {
  return time.slice(11, 16);
}

/** The last answer, kept with the place it belongs to so a moved city never shows old days. */
export type ForecastCache = { latitude: number; longitude: number; fetchedAt: number; forecast: WeatherForecast };
export function normalizeForecastCache(value: unknown): ForecastCache | null {
  const item = record(value);
  const forecast = normalizeForecast(item.forecast);
  if (!forecast || !finite(item.latitude, -90, 90) || !finite(item.longitude, -180, 180)
    || !finite(item.fetchedAt, 1, Number.MAX_SAFE_INTEGER)) return null;
  return { latitude: item.latitude, longitude: item.longitude, fetchedAt: item.fetchedAt, forecast };
}

/**
 * The IPC answer (`{ current, hourly, daily }`) as a cache entry. The command returns the
 * outlook itself, so it goes in as `forecast` here rather than being spread over the entry.
 */
export function cacheFromAnswer(answer: unknown, latitude: number, longitude: number, fetchedAt: number): ForecastCache | null {
  return normalizeForecastCache({ forecast: answer, latitude, longitude, fetchedAt });
}
