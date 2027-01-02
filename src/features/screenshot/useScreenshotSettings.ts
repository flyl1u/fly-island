import { useSyncExternalStore } from "react";
import { loadLocale, TRANSLATIONS } from "../../i18n";
import { setScreenshotCaptureDelay } from "./api.ts";
import {
  loadScreenshotSettings,
  normalizeRecordingPreferences,
  saveScreenshotSettings,
  SCREENSHOT_SETTINGS_KEY,
  type ScreenshotSettings,
} from "./storage";

function syncNativeDelay(settings: ScreenshotSettings) {
  void setScreenshotCaptureDelay(settings.captureDelaySeconds, TRANSLATIONS[loadLocale()].screenshot.delayCountdown)
    .catch(() => undefined);
}

let current: ScreenshotSettings | null = null;
const listeners = new Set<() => void>();
const snapshot = () => current ??= loadScreenshotSettings();
function refresh() {
  const next = loadScreenshotSettings();
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  current = next; listeners.forEach((listener) => listener());
}
function onStorage(event: StorageEvent) { if (!event.key || event.key === SCREENSHOT_SETTINGS_KEY) refresh(); }
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) { window.addEventListener("storage", onStorage); window.addEventListener("focus", refresh); syncNativeDelay(loadScreenshotSettings()); refresh(); }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) { window.removeEventListener("storage", onStorage); window.removeEventListener("focus", refresh); }
  };
}
export function updateScreenshotSettings(patch: Partial<ScreenshotSettings>): boolean {
  const saved = saveScreenshotSettings({ ...loadScreenshotSettings(), ...patch });
  if (saved) {
    const next = loadScreenshotSettings();
    refresh(); syncNativeDelay(next);
  }
  return saved;
}
export function updateRecordingPreferences(patch: Partial<import("./storage").RecordingPreferences>): boolean {
  const current = loadScreenshotSettings();
  return updateScreenshotSettings({
    recordingPreferences: normalizeRecordingPreferences({ ...current.recordingPreferences, ...patch }),
  });
}
export function useScreenshotSettings() { return useSyncExternalStore(subscribe, snapshot, snapshot); }
