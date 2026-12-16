import type { WeatherLocation } from "./model.ts";

export function shouldUpdateWeatherLocation(previous: WeatherLocation | null, next: WeatherLocation): boolean {
  if (!previous) return true;
  const radians = Math.PI / 180;
  const deltaLat = (next.latitude - previous.latitude) * radians;
  const deltaLon = (next.longitude - previous.longitude) * radians;
  const haversine = Math.sin(deltaLat / 2) ** 2 + Math.sin(deltaLon / 2) ** 2
    * Math.cos(previous.latitude * radians) * Math.cos(next.latitude * radians);
  return 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, haversine))) > 15;
}
