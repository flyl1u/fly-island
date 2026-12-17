import type { LocaleCode } from "../../i18n/types";
import { invoke } from "@tauri-apps/api/core";
import type { WeatherLocation, WeatherReading } from "./model";
import type { WeatherForecast } from "./forecast";

// Rust: weather/mod.rs WeatherCity and CurrentWeather (camelCase; timestamps are Unix milliseconds).
export function searchWeatherCities(name: string, language: LocaleCode): Promise<WeatherLocation[]> {
  return invoke("search_weather_cities", { name, language: language === "zh-CN" ? "zh" : "en" });
}

export type WeatherLocationSource = "windows" | "ip";
export type LocatedWeather = { location: WeatherLocation; source: WeatherLocationSource };

export function locateWeather(language: LocaleCode, silent = false): Promise<LocatedWeather> {
  return invoke("locate_weather", { language: language === "zh-CN" ? "zh" : language, silent });
}
export function getCurrentWeather(latitude: number, longitude: number): Promise<WeatherReading> {
  return invoke("get_current_weather", { latitude, longitude });
}
// Rust: weather/forecast.rs WeatherForecast (camelCase; times are the city's local wall clock).
export function getWeatherForecast(latitude: number, longitude: number): Promise<WeatherForecast> {
  return invoke("get_weather_forecast", { latitude, longitude });
}
