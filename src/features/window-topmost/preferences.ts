import { useSyncExternalStore } from "react";
import { writeJson } from "../../lib/storage";
import { loadWindowTopmostPreferences, WINDOW_TOPMOST_STORAGE_KEY, type WindowTopmostPreferences } from "./storage";

export type { WindowTopmostPreferences } from "./storage";

export function normalizeExcludedApps(text: string): string[] {
  return [...new Set(text.split(/[,，\n]+/).map((name) => name.trim().toLowerCase()).filter(Boolean))];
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
  if (!event.key || event.key === WINDOW_TOPMOST_STORAGE_KEY) refresh();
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
  const saved = writeJson(WINDOW_TOPMOST_STORAGE_KEY, { ...preferences, shortcutChosen: true });
  if (saved) refresh();
  return saved;
}

export function useWindowTopmostPreferences() {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
