import { Bell, Clipboard, CloudSun, FolderInput, Globe, History, Languages, LayoutGrid, ListChecks, Music2, Puzzle, Timer, type LucideIcon } from "lucide-react";
import { NotebookBatteryIcon } from "../battery/NotebookBatteryIcon";
import { DiskManagementIcon } from "../disk-management/DiskManagementIcon.tsx";
import { QuickLinksPageDotIcon } from "../quick-links/QuickLinksPageIcon.tsx";
import { PLUGIN_PANEL_ICONS } from "../plugins/panel";
import type { LocaleCode, Translations } from "../../i18n";
import { isPluginBarPage, type BarPluginPage } from "./barRegistry";
import type { BuiltinPageDot, PageDot } from "./types";

export const PAGE_ICONS: Record<BuiltinPageDot, LucideIcon> = {
  todo: ListChecks,
  music: Music2,
  clipboard: Clipboard,
  shelf: FolderInput,
  translation: Languages,
  // The notebook battery keeps the mark its card and its settings entry use; the plain cell
  // outline belongs to "设备电量与音频".
  battery: NotebookBatteryIcon,
  offWorkCountdown: Timer,
  history: History,
  forecast: CloudSun,
  worldClock: Globe,
  qq: Bell,
};

export const DRAWER_ICON = LayoutGrid;
type PluginVisual = Pick<BarPluginPage, "page" | "name" | "icon">;

export function barPageClass(page: PageDot) {
  return page === "qq" ? "messages" : isPluginBarPage(page) ? "plugin" : page;
}

export function barPageVisual(page: PageDot, plugins: readonly PluginVisual[], t: Translations, locale: LocaleCode) {
  if (isPluginBarPage(page)) {
    const plugin = plugins.find((item) => item.page === page);
    const label = plugin
      ? (locale === "zh-CN" ? plugin.name["zh-CN"] : (plugin.name[locale] ?? plugin.name.en))
      : page.slice("plugin:".length);
    // The island's page button uses the same "local drive + USB stick" mark as
    // the plugin's card and settings entry, not the old removable-drive icon.
    const Icon = page === "plugin:externalStorage"
      ? DiskManagementIcon
      : page === "plugin:quickLinks"
        ? QuickLinksPageDotIcon
        : (plugin ? PLUGIN_PANEL_ICONS[plugin.icon] : Puzzle);
    return { Icon, label };
  }
  return { Icon: PAGE_ICONS[page], label: page === "qq" ? t.messages.title : t.island.pageNames[page] };
}
