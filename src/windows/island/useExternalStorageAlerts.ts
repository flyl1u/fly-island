import { useEffect, useRef } from "react";
import { useExternalStorage } from "../../features/external-storage";
import { setDiskTab } from "../../features/local-disk";
import { pluginPageId, type IslandFeatures } from "./features";
import { isIslandVisible } from "./api";
import type { IslandModeReason } from "./diagnosticMode";
import type { IslandMode, IslandPage } from "./types";

/**
 * A newly inserted volume opens the External Storage page once. Unlike a plugin alert this never
 * collapses the island when the user answers: the file list must stay visible after "Yes".
 *
 * Two things stop it from interrupting:
 * - a full-screen game (`quiet`): the island is not popped up at all, and the volume stays
 *   pending, so it is offered as soon as quiet ends;
 * - another island page on screen: the pending card is enough of a hint, and yanking the
 *   user out of what they were doing is not.
 */
export function useExternalStorageAlerts(
  features: IslandFeatures,
  quiet: boolean,
  mode: IslandMode,
  currentPage: IslandPage | null,
  openIslandPage: (page: ReturnType<typeof pluginPageId>, reason?: IslandModeReason) => void,
) {
  const enabled = features.pluginPages?.some((info) => info.id === "externalStorage") === true;
  const state = useExternalStorage();
  const announced = useRef<string | null>(null);
  const target = pluginPageId("externalStorage");
  useEffect(() => {
    if (!enabled || !state.preferences.autoOpen) return;
    const id = state.pendingIds[0] ?? null;
    if (!id) {
      announced.current = null;
      return;
    }
    if (announced.current === id) return;
    if (quiet) return;
    if (mode === "expanded" && currentPage !== null && currentPage !== target) {
      // Someone is actively viewing another expanded page; mark it announced so leaving that
      // page later does not switch under them.
      announced.current = id;
      return;
    }
    let cancelled = false;
    void isIslandVisible()
      .then((visible) => {
        if (cancelled || !visible) return;
        announced.current = id;
        // The lazy panel may first mount after the arrival has already been recorded.
        setDiskTab("external");
        openIslandPage(target, "plugin_alert");
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [enabled, quiet, mode, currentPage, target, state.pendingIds, state.preferences.autoOpen, openIslandPage]);
}
