import { invoke } from "@tauri-apps/api/core";

/** Rust: holidays.rs fetch_holiday_json. Returns raw JSON text keyed by year. */
export function fetchHolidayJson(years: number[]): Promise<Record<string, string>> {
  return invoke("fetch_holiday_json", { years });
}
