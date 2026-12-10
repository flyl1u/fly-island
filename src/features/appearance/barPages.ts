import { isBatteryFullForBar } from "../battery/fullCharge.ts";
import type { BatterySnapshot } from "../battery/snapshot";
import type { IslandSettings, PageDot } from "./types";

export type BarPageState = {
  /** Whether each feature supplies a page/action at all, separate from its bar visibility. */
  available: Partial<Record<PageDot, boolean>>;
  translationShortcutAvailable: boolean;
  shelfCount: number;
  battery: BatterySnapshot | null;
  collapsedWeatherVisible: boolean;
  /** An empty shelf stays reachable while it is open, including during a file drop. */
  activePage?: string;
};

/** The same visibility rules drive the actual header, wheel order and appearance preview. */
export function visibleBarPages(settings: IslandSettings, state: BarPageState): PageDot[] {
  return settings.pageOrder.filter((page) => {
    if (!state.available[page]) return false;
    switch (page) {
      case "translation":
        return settings.translationShowInBar || !state.translationShortcutAvailable;
      case "shelf":
        return settings.fileShelfBarMode === "always" || state.shelfCount > 0 || state.activePage === "shelf";
      case "battery":
        return !settings.batteryHideWhenFullInBar || !isBatteryFullForBar(state.battery);
      case "forecast":
        return settings.weatherShowInBar || !state.collapsedWeatherVisible;
      default:
        return true;
    }
  });
}
