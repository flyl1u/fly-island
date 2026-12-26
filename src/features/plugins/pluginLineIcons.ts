// Line icons for a development plugin outside the catalog, which has no app icon: its tile on the card
// and in the settings sidebar. Catalog plugins show their full-colour app icons everywhere.
import { Activity, BatteryMedium, CloudSun, Clock3, Link2, ScanLine, Eye, Gauge, HeartPulse, Puzzle, Timer, type LucideIcon } from "lucide-react";
import { NotebookBatteryIcon } from "../battery/NotebookBatteryIcon";
import { DiskManagementIcon } from "../disk-management/DiskManagementIcon.tsx";
import type { PluginPanelIcon } from "./panelTypes";

const PLUGIN_LINE_ICONS: Readonly<Record<string, LucideIcon>> = {
  clockWeather: CloudSun,
  centeredClock: Clock3,
  screenshot: ScanLine,
  // The notebook battery draws the same laptop-with-battery-badge mark as its market tile; the
  // plain cell outline belongs to "设备电量与音频" (BatteryMedium).
  battery: NotebookBatteryIcon,
  "eye-care": Eye,
  "device-battery": BatteryMedium,
  // The drive the plugin's own page header draws: without an entry here the page falls back to the
  // puzzle that also stands for the generic "插件" page, so the two are easy to mix up.
  // A fixed local drive in front of a removable USB stick: the plugin covers both
  // kinds of storage, so it no longer uses the single portable-drive mark.
  "externalStorage": DiskManagementIcon,
  // The link mark the quick-links page button uses, so the classic sidebar keeps the same symbol.
  quickLinks: Link2,
};

const PANEL_ICONS: Record<PluginPanelIcon, LucideIcon> = {
  battery: BatteryMedium, "heart-pulse": HeartPulse, activity: Activity, timer: Timer, gauge: Gauge, puzzle: Puzzle,
};

/** A plugin outside the catalog goes by the panel icon its manifest names. */
export function pluginLineIcon(id: string, panelIcon?: PluginPanelIcon): LucideIcon {
  return PLUGIN_LINE_ICONS[id] ?? (panelIcon ? PANEL_ICONS[panelIcon] : undefined) ?? Puzzle;
}
