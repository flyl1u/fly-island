import { readJson } from "../../lib/storage.ts";

export const WINDOW_TOPMOST_STORAGE_KEY = "fly-island-window-topmost";
const LEGACY_DEFAULT_SHORTCUT = "Ctrl+Win+T";

export type WindowTopmostPreferences = {
  shortcut: string;
  showBorder: boolean;
  playSound: boolean;
  excludedApps: string[];
};

export function normalizeWindowTopmostPreferences(raw: unknown): WindowTopmostPreferences {
  const value = raw as Partial<WindowTopmostPreferences & { shortcutChosen: boolean }> | undefined;
  const savedShortcut = typeof value?.shortcut === "string" ? value.shortcut.trim() : "";
  // Older builds could save the then-default shortcut while editing unrelated preferences.
  const inheritedDefault = savedShortcut === LEGACY_DEFAULT_SHORTCUT && value?.shortcutChosen !== true;
  return {
    shortcut: inheritedDefault ? "" : savedShortcut,
    showBorder: typeof value?.showBorder === "boolean" ? value.showBorder : true,
    playSound: value?.playSound === true,
    excludedApps: Array.isArray(value?.excludedApps) ? value.excludedApps.filter((name) => typeof name === "string") : [],
  };
}

export function loadWindowTopmostPreferences() {
  return normalizeWindowTopmostPreferences(readJson(WINDOW_TOPMOST_STORAGE_KEY));
}
