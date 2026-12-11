import { invoke } from "@tauri-apps/api/core";
import type { WindowTopmostPreferences } from "./preferences";

export const configureWindowTopmost = (enabled: boolean, { shortcut, ...options }: WindowTopmostPreferences) =>
  invoke<void>("configure_window_topmost", { enabled, shortcut, options });

export const clearWindowTopmost = () => invoke<void>("clear_window_topmost");

export type WindowTopmostApp = { executable: string; name: string };

export const listWindowTopmostApps = () => invoke<WindowTopmostApp[]>("list_window_topmost_apps");
