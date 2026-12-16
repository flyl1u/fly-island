import { useCenteredClock } from "../centered-clock";
import { fitClockWeather, useClockWeather, useCurrentWeather } from "../weather";
import type { IslandSettings } from "./types";

/** For settings' sample island: use the same slot and width rules as the real collapsed island. */
export function useCollapsedWeatherEntry(settings: IslandSettings, readWeather = true) {
  const weather = useClockWeather();
  const centered = useCenteredClock();
  const available = weather.installed && weather.settings.showWeather && weather.settings.location !== null;
  const reading = useCurrentWeather(readWeather && available && !settings.collapsedHidden.includes("weather"), weather.settings.location);
  const clockOn = weather.installed && weather.settings.showClock && !settings.collapsedHidden.includes("clock")
    && !(centered.installed && !settings.collapsedHidden.includes("centeredClock") && (centered.settings.showTime || centered.settings.showDate));
  const secondaryClockOn = clockOn && weather.settings.showSecondaryClock && weather.settings.worldClocks.length > 0;
  const width = settings.collapsedAutoWidth ? settings.collapsedAutoWidthMax : settings.collapsedWidth;
  const fit = fitClockWeather(width, clockOn, reading !== null, settings.islandFontPercent / 100, secondaryClockOn);
  const worldClockAvailable = weather.installed
    && (weather.settings.worldClocks.length > 0 || (weather.settings.showClock && settings.worldClockShowInBar));
  return { available, visible: fit.weather, clockVisible: fit.clock, worldClockAvailable };
}
