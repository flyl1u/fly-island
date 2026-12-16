import { readJson, writeJson } from "../../lib/storage.ts";
import { normalizeForecastCache, type ForecastCache } from "./forecast.ts";
import {
  normalizeClockWeatherSettings, normalizeWeatherCache, normalizeWeatherLocation,
  type ClockWeatherSettings, type WeatherCache, type WeatherLocation,
} from "./model.ts";
import { normalizeWorldClocks } from "./worldClock.ts";

export const CLOCK_WEATHER_KEY = "fly-island-clock-weather";
export const WEATHER_CACHE_KEY = "fly-island-weather-cache";
export const loadClockWeatherSettings = () => normalizeClockWeatherSettings(readJson(CLOCK_WEATHER_KEY));
export type ClockWeatherSettingsUpdate = Partial<Omit<ClockWeatherSettings, "location">> & { location?: WeatherLocation };

export function saveClockWeatherSettings(update: ClockWeatherSettingsUpdate): boolean {
  // Another window may have saved settings since the caller last rendered.
  const current = loadClockWeatherSettings();
  if ("location" in update) {
    const location = normalizeWeatherLocation(update.location);
    if (!location) return false;
    current.location = location;
  }
  return writeJson(CLOCK_WEATHER_KEY, {
    ...current,
    showClock: update.showClock ?? current.showClock,
    showWeather: update.showWeather ?? current.showWeather,
    rainAlerts: update.rainAlerts ?? current.rainAlerts,
    autoLocate: update.autoLocate ?? current.autoLocate,
    worldClocks: "worldClocks" in update ? normalizeWorldClocks(update.worldClocks) : current.worldClocks,
    showSecondaryClock: update.showSecondaryClock ?? current.showSecondaryClock,
  });
}
export const loadWeatherCache = () => normalizeWeatherCache(readJson(WEATHER_CACHE_KEY));
export const saveWeatherCache = (cache: WeatherCache) => writeJson(WEATHER_CACHE_KEY, cache);

export const FORECAST_CACHE_KEY = "fly-island-weather-forecast";
export const loadForecastCache = () => normalizeForecastCache(readJson(FORECAST_CACHE_KEY));
export const saveForecastCache = (cache: ForecastCache) => writeJson(FORECAST_CACHE_KEY, cache);
