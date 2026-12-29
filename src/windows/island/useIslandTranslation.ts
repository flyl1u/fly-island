import { useCallback } from "react";
import { toggleTranslationWindow } from "../../features/translation/api";
import { useTranslationEnabled } from "../../features/translation/useTranslationEnabled";
import { useTranslationIslandShortcut } from "../../features/translation/useTranslationIslandShortcut";
import type { IslandModeReason } from "./diagnosticMode";
import type { IslandMode, IslandPage } from "./types";

function reportOpenFailure(error: unknown) {
  console.error("Failed to open translation", error);
}

/**
 * Where translation opens from the island: its own window, or the island's translation
 * page when `inIsland` is on. Covers the header's translation capsule and the global shortcut.
 */
export function useIslandTranslation(
  enabled: boolean,
  inIsland: boolean,
  mode: IslandMode,
  page: IslandPage,
  openIslandPage: (page: IslandPage, reason?: IslandModeReason) => void,
  collapseIsland: (reason?: IslandModeReason) => void,
) {
  const shortcutAvailable = useTranslationEnabled(enabled, inIsland);

  const openTranslator = useCallback(() => {
    if (inIsland) openIslandPage("translation");
    else void toggleTranslationWindow().catch(reportOpenFailure);
  }, [inIsland, openIslandPage]);

  // The shortcut toggles the page, as it toggles the window.
  useTranslationIslandShortcut(enabled && inIsland, () => {
    if (mode === "expanded" && page === "translation") collapseIsland("shortcut");
    else openIslandPage("translation", "shortcut");
  });

  return { openTranslator, shortcutAvailable };
}
