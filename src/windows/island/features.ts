import { islandPanelActions } from "../../features/plugins/panelActions.ts";
import type { InstalledPlugin, Localized, PluginsSnapshot } from "../../features/plugins/api";
import type { LocaleCode } from "../../i18n/types";
import { isPluginPanelIcon, type PluginPanelIcon } from "../../features/plugins/panelTypes.ts";
import type { MessageSource } from "../../features/messages/messagePreview";
import { DEFAULT_SOURCE_ORDER } from "../../features/messages/sourceOrder.ts";
import type { BuiltinPage, IslandPage, PluginPage } from "./types";
import { PLUGIN_RUNTIME_ENABLED } from "../../features/releaseFlags.ts";

/** A plugin's own page: its button in the header and the panel the page shows. */
export type PluginPageInfo = {
  page: PluginPage;
  id: string;
  name: Localized;
  icon: PluginPanelIcon;
  /** Rows and buttons the plugin reports now, so the island can size the page around them. */
  rows: number;
  actions: number;
  /** Whether the panel carries a note line under its headline, which takes a line of height. */
  note: boolean;
  /** External Storage only: the snooze delay picker is expanded and needs extra height. */
  snooze?: boolean;
  /** External Storage only: the page shows the volume list instead of a folder. */
  home?: boolean;
  /** External Storage only: the file area is the icon grid, which is five per row. */
  icons?: boolean;
  /** Quick Links only: the page shows the URL editor instead of the icon grid. */
  editing?: boolean;
  /** Quick Links only: measured height of the open editor, so the island can stretch to fit it. */
  editorHeight?: number;
  /** Disk Management only: which sub-feature is currently on screen. */
  diskTab?: "local" | "external";
  /** Disk Management only: whether the drives beyond the first four are unfolded. */
  localDiskFold?: boolean;
  /** Something worth a look (a break due, a low battery): a dot on the page's button. */
  attention: boolean;
  /**
   * Attention without a deadline: the plugin wants the island, not a full-screen window (Eye
   * Care's break time). The island opens on this page and stays until the plugin's actions
   * clear it; a row that counts down or up keeps the page quiet and brings a window instead.
   */
  islandAlert: boolean;
};

/** Which modules are switched on; an off module is hidden on the island. */
export type IslandFeatures = {
  todo: boolean;
  music: boolean;
  clipboard: boolean;
  shelf: boolean;
  qq: boolean;
  wechat: boolean;
  qqMail: boolean;
  telegram?: boolean;
  plugin?: boolean;
  /** Office clients installed from the plugin market and switched on. */
  dingtalk?: boolean;
  feishu?: boolean;
  wecom?: boolean;
  /** The AI Agent switch; off hides the Agent page. */
  agents: boolean;
  /** Translation is on and set to open as an island page rather than its own window. */
  translation: boolean;
  battery?: boolean;
  /** The off-work countdown plugin is installed and switched on. */
  offWorkCountdown?: boolean;
  /** The time and weather plugin is installed; its page opens from the weather on the collapsed island. */
  forecast?: boolean;
  /** The world clock page inside Clock & Weather; opens from the collapsed clock or icon bar fallback. */
  worldClock?: boolean;
  /** Notification capture is on; shows the history page. */
  history?: boolean;
  /** Installed, enabled plugins that bring a page of their own. */
  pluginPages?: readonly PluginPageInfo[];
};

const PAGE_ORDER: BuiltinPage[] = ["todo", "music", "clipboard", "shelf", "qq", "agents", "translation", "battery", "offWorkCountdown", "forecast", "worldClock", "history"];

/**
 * A plugin's name in the reader's language, falling back to English when the
 * manifest only ships the two required languages.
 */
export function localizedName(name: Localized, locale: LocaleCode): string {
  if (locale === "zh-CN") return name["zh-CN"];
  return name[locale] ?? name.en;
}

/** The page id of a plugin's page; the plugin id is namespaced so it can never meet a built-in. */
export function pluginPageId(id: string): PluginPage {
  return `plugin:${id}`;
}

export function isPluginPage(page: IslandPage): page is PluginPage {
  return page.startsWith("plugin:");
}

export function pluginIdOfPage(page: PluginPage): string {
  return page.slice("plugin:".length);
}

/** The pages of the plugins installed, enabled and declaring a panel, in id order. */
export function pluginPagesFrom(installed: Record<string, InstalledPlugin>, live: PluginsSnapshot["live"]): PluginPageInfo[] {
  return Object.values(installed)
    .sort((left, right) => left.manifest.id.localeCompare(right.manifest.id))
    .filter((plugin) => plugin.enabled && plugin.manifest.contributes.includes("panel") && plugin.manifest.panel)
    .map((plugin) => {
      const panel = live[plugin.manifest.id]?.panel;
      const icon = plugin.manifest.panel?.icon ?? "";
      const rows = panel?.rows ?? [];
      const attention = panel?.attention === true;
      return {
        page: pluginPageId(plugin.manifest.id),
        id: plugin.manifest.id,
        name: plugin.manifest.name,
        icon: isPluginPanelIcon(icon) ? icon : "puzzle",
        rows: rows.length,
        actions: islandPanelActions(panel).length,
        note: panel ? Boolean(panel.note) : true,
        attention,
        islandAlert: attention && rows.length > 0
          && rows.every((row) => row.countdownTo === null && row.countUpFrom == null),
      };
    });
}

export function isPageEnabled(page: IslandPage, features: IslandFeatures): boolean {
  if (page === "settings") return true;
  if (page === "history") return features.history === true;
  if (isPluginPage(page)) return features.pluginPages?.some((info) => info.page === page) ?? false;
  return page === "qq"
    ? features.qq || features.wechat || features.qqMail || features.telegram === true || features.dingtalk === true || features.feishu === true || features.wecom === true
      || (PLUGIN_RUNTIME_ENABLED && features.plugin === true)
    : features[page] === true;
}

/** `page` when it is on, otherwise the first page that is, or null when every page is off. */
export function resolveIslandPage(page: IslandPage, features: IslandFeatures): IslandPage | null {
  if (isPageEnabled(page, features)) return page;
  return PAGE_ORDER.find((candidate) => isPageEnabled(candidate, features)) ?? features.pluginPages?.[0]?.page ?? null;
}

/**
 * The page the island keeps open. A clipboard opened in its own window is no island page, so a
 * remembered clipboard page moves on: otherwise every click on the island would only open that
 * window again and the island could never reach another page.
 */
export function islandPageFor(page: IslandPage, features: IslandFeatures, clipboardDetached: boolean): IslandPage | null {
  return resolveIslandPage(page, clipboardDetached ? { ...features, clipboard: false } : features);
}

/** `source` when it is on, otherwise the first message source that is (or `source` if none). */
export function resolveMessageSource(source: MessageSource, features: IslandFeatures): MessageSource {
  const enabled = (candidate: MessageSource) => (PLUGIN_RUNTIME_ENABLED || candidate !== "plugin") && features[candidate] === true;
  if (enabled(source)) return source;
  return DEFAULT_SOURCE_ORDER.find(enabled) ?? (source === "plugin" && !PLUGIN_RUNTIME_ENABLED ? "qqMail" : source);
}
