import { useSyncExternalStore } from "react";
import { readString, writeString } from "../../lib/storage.ts";

/** 旧版设置界面：侧栏回到 3.5 及更早的线性图标，而不是 3.6.2 的彩色分类图标。 */
export const LEGACY_SETTINGS_UI_KEY = "fly-island-settings-legacy-ui";

export function loadLegacySettingsUi(): boolean {
  // 默认关闭，保留 3.6.2 的彩色图标；想回到旧版线性图标的用户主动打开。
  return readString(LEGACY_SETTINGS_UI_KEY) === "true";
}

// The standalone settings window does not install lib/sameWindowStorageEvents, so a write here
// would not reach this window's own listeners; a module store keeps every subscriber in step and
// still follows writes from the island window.
let current = loadLegacySettingsUi();
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== LEGACY_SETTINGS_UI_KEY && event.key !== null) return;
    current = loadLegacySettingsUi();
    notify();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}

function getSnapshot() {
  return current;
}

export function saveLegacySettingsUi(enabled: boolean) {
  current = enabled;
  writeString(LEGACY_SETTINGS_UI_KEY, enabled ? "true" : "false");
  notify();
}

export function useLegacySettingsUi(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
