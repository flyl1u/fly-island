import type { InstalledPlugin, Localized } from "../plugins/api";
import { isPluginPanelIcon, type PluginPanelIcon } from "../plugins/panelTypes.ts";
import type { BuiltinPageDot, PluginPageDot } from "./types";

export const NATIVE_BAR_PLUGINS = ["battery", "offWorkCountdown", "forecast", "worldClock"] as const satisfies readonly BuiltinPageDot[];
export type NativeBarPage = typeof NATIVE_BAR_PLUGINS[number];
export type BarPluginPage = { page: PluginPageDot; name: Localized; icon: PluginPanelIcon; enabled: boolean };
export type BarPageRegistry = {
  native: readonly NativeBarPage[] | null;
  plugins: readonly BarPluginPage[] | null;
  ready: boolean;
  hasPluginMessages: boolean;
};

export function isPluginBarPage(page: string): page is PluginPageDot {
  return page.startsWith("plugin:");
}

/** Match the original header's manifest-id order, including disabled installed panels. */
export function barPluginPagesFrom(installed: Record<string, InstalledPlugin>): BarPluginPage[] {
  return Object.values(installed)
    .sort((a, b) => a.manifest.id.localeCompare(b.manifest.id))
    .filter(({ manifest }) => manifest.contributes.includes("panel") && manifest.panel)
    .map(({ manifest, enabled }) => {
      const icon = manifest.panel?.icon ?? "";
      return { page: `plugin:${manifest.id}`, name: manifest.name, icon: isPluginPanelIcon(icon) ? icon : "puzzle", enabled };
    });
}
