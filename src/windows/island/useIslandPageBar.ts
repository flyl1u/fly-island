import { useCallback, useEffect, useMemo } from "react";
import { movePageBar, pageBarLayout, reorderPageBar, samePageBar, type PageBarOrders, type PageBarZone } from "../../features/appearance/barLayout";
import type { BarPageState } from "../../features/appearance/barPages";
import type { IslandSettings, PageDot } from "../../features/appearance/types";
import { useBarPageRegistry } from "../../features/appearance/useBarPageRegistry";
import { isPageEnabled, type IslandFeatures } from "./features";

type SaveSettings = (update: (current: IslandSettings) => IslandSettings) => void;

/** The header's actual entries, independent of the pages that can be navigated to. */
export function useIslandPageBar(settings: IslandSettings, setSettings: SaveSettings, features: IslandFeatures, {
  shelfCount, battery, translationShortcutAvailable, collapsedWeatherVisible, collapsedClockVisible, worldClockBarAvailable, activePage,
}: Omit<BarPageState, "available" | "registry"> & { worldClockBarAvailable?: boolean }) {
  const registry = useBarPageRegistry();
  const state = useMemo<BarPageState>(() => ({
    available: {
      ...features, translation: settings.translationEnabled, qq: isPageEnabled("qq", features),
      worldClock: worldClockBarAvailable ?? features.worldClock,
      ...Object.fromEntries((features.pluginPages ?? []).map(({ page }) => [page, true])),
    },
    registry, shelfCount, battery, translationShortcutAvailable, collapsedWeatherVisible, collapsedClockVisible, activePage,
  }), [features, settings.translationEnabled, worldClockBarAvailable, registry, shelfCount, battery, translationShortcutAvailable, collapsedWeatherVisible, collapsedClockVisible, activePage]);
  const layout = useMemo(() => pageBarLayout(settings, state), [settings, state]);

  const save = useCallback((change: (current: IslandSettings, orders: PageBarOrders) => PageBarOrders) => {
    setSettings((current) => {
      const next = change(current, pageBarLayout(current, state));
      return samePageBar(current, next) ? current : { ...current, pageOrder: next.pageOrder, pageDrawer: next.pageDrawer };
    });
  }, [setSettings, state]);

  // A legacy registry must be loaded before saving its old order. Later installs/uninstalls
  // and feature switches also reconcile the persisted lists, even while the island is collapsed.
  useEffect(() => {
    if (registry.ready && !samePageBar(settings, layout)) {
      setSettings((current) => current === settings ? { ...current, pageOrder: layout.pageOrder, pageDrawer: layout.pageDrawer } : current);
    }
  }, [layout, registry.ready, settings, setSettings]);

  const onReorder = useCallback((order: PageDot[]) => save((_current, orders) => reorderPageBar(orders, order)), [save]);
  const onMove = useCallback((page: PageDot, zone: PageBarZone, before: PageDot | null) => {
    save((current, orders) => movePageBar(current, state, orders, page, zone, before));
  }, [save, state]);
  return { ...layout, state, onReorder, onMove };
}
