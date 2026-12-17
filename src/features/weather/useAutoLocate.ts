import { useEffect, useRef } from "react";
import type { LocaleCode } from "../../i18n/types";
import { loadNativePluginStates } from "../plugins/native/storage";
import { locateWeather } from "./api";
import { shouldUpdateWeatherLocation } from "./autoLocateDistance";
import { normalizeWeatherLocation, type ClockWeatherSettings } from "./model";
import { loadClockWeatherSettings } from "./storage";
import { setClockWeatherSettings } from "./useClockWeather";

const STARTUP_DELAY = 4_000;
const REFRESH_INTERVAL = 6 * 60 * 60_000;
const MIN_INTERVAL = 30 * 60_000;

function isActive() {
  const settings = loadClockWeatherSettings();
  return settings.autoLocate && settings.showWeather && loadNativePluginStates().enabled.clockWeather;
}

export async function autoLocateWeather(locale: LocaleCode, isCurrent: () => boolean) {
  if (!isCurrent() || !isActive()) return "cancelled";
  const before = loadClockWeatherSettings().location;
  const result = await locateWeather(locale, true);
  if (!isCurrent() || !isActive()) return "cancelled";
  const latest = loadClockWeatherSettings().location;
  // A manual Locate in another window can finish while the silent request is in flight.
  if (latest?.latitude !== before?.latitude || latest?.longitude !== before?.longitude || latest?.name !== before?.name) return "cancelled";
  const location = normalizeWeatherLocation(result.location);
  if (!location) throw new Error("Invalid weather location");
  if (!shouldUpdateWeatherLocation(latest, location)) return "unchanged";
  return setClockWeatherSettings({ location }) ? "updated" : "saveError";
}

// Only the island owns background timers. The settings window can also run a user-initiated check.
export function useAutoLocate(installed: boolean, settings: ClockWeatherSettings, locale: LocaleCode) {
  const active = installed && settings.showWeather && settings.autoLocate;
  const startup = useRef(active);
  const lastAttempt = useRef(-Infinity);
  const language = useRef(locale);
  useEffect(() => { language.current = locale; }, [locale]);
  useEffect(() => {
    if (!active) {
      startup.current = false;
      return;
    }
    let current = true;
    const check = () => {
      const now = Date.now();
      if (now - lastAttempt.current < MIN_INTERVAL) return;
      lastAttempt.current = now;
      void autoLocateWeather(language.current, () => current).catch(() => {});
    };
    const first = startup.current ? window.setTimeout(() => {
      startup.current = false;
      check();
    }, STARTUP_DELAY) : undefined;
    const timer = window.setInterval(check, REFRESH_INTERVAL);
    return () => {
      current = false;
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [active]);
}
