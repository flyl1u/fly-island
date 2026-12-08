import { useSyncExternalStore } from "react";
import { readJson, writeJson } from "../../lib/storage";

const STORAGE_KEY = "fly-island-window-topmost";
export const DEFAULT_WINDOW_TOPMOST_SHORTCUT = "Ctrl+Win+T";

export type WindowTopmostPreferences = {
  shortcut: string;
  showBorder: boolean;
  playSound: boolean;
  excludedApps: string[];
};

export function normalizeExcludedApps(text: string): string[] {
  return [...new Set(text.split(/[,，\n]+/).map((name) => name.trim().toLowerCase()).filter(Boolean))];
}

export function loadWindowTopmostPreferences(): WindowTopmostPreferences {
  const value = readJson(STORAGE_KEY) as Partial<WindowTopmostPreferences> | undefined;
  return {
    shortcut: typeof value?.shortcut === "string" && value.shortcut.trim() ? value.shortcut : DEFAULT_WINDOW_TOPMOST_SHORTCUT,
    showBorder: typeof value?.showBorder === "boolean" ? value.showBorder : true,
    playSound: value?.playSound === true,
    excludedApps: Array.isArray(value?.excludedApps) ? value.excludedApps.filter((name) => typeof name === "string") : [],
  };
}

let current: WindowTopmostPreferences | undefined;
const listeners = new Set<() => void>();
const snapshot = () => current ??= loadWindowTopmostPreferences();

function refresh() {
  const next = loadWindowTopmostPreferences();
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  current = next;
  listeners.forEach((listener) => listener());
}

function onStorage(event: StorageEvent) {
  if (!event.key || event.key === STORAGE_KEY) refresh();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", refresh);
    refresh();
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", refresh);
    }
  };
}

export function saveWindowTopmostPreferences(preferences: WindowTopmostPreferences): boolean {
  const saved = writeJson(STORAGE_KEY, preferences);
  if (saved) refresh();
  return saved;
}

export function useWindowTopmostPreferences() {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
