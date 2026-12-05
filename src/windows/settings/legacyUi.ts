import { useSyncExternalStore } from "react";
import { readString, writeString } from "../../lib/storage.ts";

/** Optional monochrome line icons in the settings sidebar instead of colored category icons. */
export const LEGACY_SETTINGS_UI_KEY = "fly-island-settings-legacy-ui";

export function loadLegacySettingsUi(): boolean {
  // Defaults off so the sidebar shows colored category icons unless the user opts in.
  return readString(LEGACY_SETTINGS_UI_KEY) === "true";
}

// The standalone settings window does not install lib/sameWindowStorageEvents, so a write here
// would not reach this window's own listeners; a local subscriber set keeps same-window views
// in sync while the storage listener follows writes from the island window.
const listeners = new Set<() => void>();

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== LEGACY_SETTINGS_UI_KEY && event.key !== null) return;
    onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}

export function saveLegacySettingsUi(enabled: boolean): boolean {
  if (!writeString(LEGACY_SETTINGS_UI_KEY, String(enabled))) return false;
  for (const listener of listeners) listener();
  return true;
}

export function useLegacySettingsUi(): boolean {
  return useSyncExternalStore(subscribe, loadLegacySettingsUi, loadLegacySettingsUi);
}
