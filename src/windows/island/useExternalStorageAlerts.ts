import { useEffect, useRef } from "react";
import { useExternalStorage } from "../../features/external-storage";
import { pluginPageId } from "./features";
import { isIslandVisible } from "./api";
import type { IslandModeReason } from "./diagnosticMode";

/**
 * A newly inserted volume opens the External Storage page once. Unlike a plugin alert this never
 * collapses the island when the user answers: the file list must stay visible after "Yes".
 */
export function useExternalStorageAlerts(
  enabled: boolean,
  openIslandPage: (page: ReturnType<typeof pluginPageId>, reason?: IslandModeReason) => void,
) {
  const state = useExternalStorage();
  const announced = useRef<string | null>(null);
  useEffect(() => {
    if (!enabled || !state.preferences.autoOpen) return;
    const id = state.pendingIds[0] ?? null;
    if (!id) {
      announced.current = null;
      return;
    }
    if (announced.current === id) return;
    announced.current = id;
    void isIslandVisible()
      .then((visible) => { if (visible) openIslandPage(pluginPageId("external-storage"), "plugin_alert"); })
      .catch(() => {});
  }, [enabled, state.pendingIds, state.preferences.autoOpen, openIslandPage]);
}
