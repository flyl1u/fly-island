import { invoke } from "@tauri-apps/api/core";

/** Resumes the main page before another window sends it a request. */
export function wakeIslandForEvent() {
  return invoke<void>("wake_island_for_event");
}
