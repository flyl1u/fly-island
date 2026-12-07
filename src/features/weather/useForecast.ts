import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { getWeatherForecast } from "./api";
import { FORECAST_REFRESH_MS, RAIN_ALERT_MS, cacheFromAnswer, createRainAlertState, takeRainAlert, type RainAlert, type WeatherForecast } from "./forecast";
import { nextWeatherDelay, sameLocation, type WeatherLocation } from "./model";
import { FORECAST_CACHE_KEY, loadForecastCache, saveForecastCache } from "./storage";

function forecastStore(location: WeatherLocation) {
  const cached = loadForecastCache();
  const usable = cached && sameLocation(cached, location) ? cached : null;
  let value: WeatherForecast | null = usable?.forecast ?? null;
  let fetchedAt = usable?.fetchedAt ?? 0;
  let poll = 0;
  let failures = 0;
  let generation = 0;
  let pending: ReturnType<typeof getWeatherForecast> | null = null;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((listener) => listener());

  const refresh = async () => {
    const token = generation;
    try {
      const request = pending ??= getWeatherForecast(location.latitude, location.longitude);
      const result = await request.finally(() => { if (pending === request) pending = null; });
      if (token !== generation || !listeners.size) return;
      const fetched = Date.now();
      const next = cacheFromAnswer(result, location.latitude, location.longitude, fetched);
      if (next) {
        failures = 0;
        value = next.forecast;
        fetchedAt = next.fetchedAt;
        saveForecastCache(next);
        emit();
      } else {
        failures += 1;
      }
    } catch {
      if (token === generation) failures += 1;
    }
    if (token === generation && listeners.size) {
      poll = window.setTimeout(() => { void refresh(); }, nextWeatherDelay(failures));
    }
  };

  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== FORECAST_CACHE_KEY) return;
    const next = loadForecastCache();
    if (!next || !sameLocation(next, location)) return;
    if (next.fetchedAt <= fetchedAt) return;
    value = next.forecast;
    fetchedAt = next.fetchedAt;
    emit();
  };

  return {
    snapshot: () => value,
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (listeners.size === 1) {
        generation += 1;
        failures = 0;
        window.addEventListener("storage", onStorage);
        const remaining = fetchedAt ? FORECAST_REFRESH_MS - (Date.now() - fetchedAt) : 0;
        if (remaining <= 0) void refresh();
        else poll = window.setTimeout(() => { void refresh(); }, remaining);
      }
      return () => {
        listeners.delete(listener);
        if (!listeners.size) {
          generation += 1;
          window.clearTimeout(poll);
          window.removeEventListener("storage", onStorage);
        }
      };
    },
  };
}

let lastStore: { key: string; store: ReturnType<typeof forecastStore> } | undefined;
const locationKey = (location: WeatherLocation) => location.latitude + "/" + location.longitude;
const none = () => null;
const noSubscription = () => () => {};

/** The 15-day outlook for this place, fetched every half hour and shared by the page and the rain alert. */
export function useForecast(enabled: boolean, location: WeatherLocation | null): WeatherForecast | null {
  const key = enabled && location ? locationKey(location) : "";
  if (key && location && lastStore?.key !== key) lastStore = { key, store: forecastStore(location) };
  const store = key ? lastStore?.store : undefined;
  const subscribe = useCallback((listener: () => void) => store ? store.subscribe(listener) : noSubscription(), [store]);
  return useSyncExternalStore(subscribe, store?.snapshot ?? none, none);
}

/**
 * A rain alert for the next wet two hours, announced once per spell and only while the island
 * is a line on screen; a dismissed or expanded island hears nothing.
 */
export function useRainAlert(forecast: WeatherForecast | null, location: WeatherLocation | null, canShow: boolean): RainAlert | null {
  const key = location ? locationKey(location) : "";
  const [alert, setAlert] = useState<(RainAlert & { key: string }) | null>(null);
  const state = useRef({ key, rain: createRainAlertState() });
  useEffect(() => {
    if (state.current.key !== key) state.current = { key, rain: createRainAlertState() };
    if (!canShow || !forecast) { setAlert(null); return; }
    const next = takeRainAlert(state.current.rain, forecast.hourly, Date.now(), forecast.utcOffsetSeconds);
    if (next) setAlert({ ...next, key });
  }, [forecast, canShow, key]);
  useEffect(() => {
    if (alert === null) return;
    const timer = window.setTimeout(() => setAlert(null), RAIN_ALERT_MS);
    return () => window.clearTimeout(timer);
  }, [alert]);
  return canShow && forecast && alert?.key === key ? alert : null;
}
