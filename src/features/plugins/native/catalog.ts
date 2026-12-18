// Plugins built into the island's own source. Installing one switches on a feature that lives
// beside the original ones (a message source, an Agent provider, a collapsed status); nothing else changes until then.

import marketPackageIds from "../../../../plugins/market-packages.json" with { type: "json" };

export type NativePluginId = "dingtalk" | "feishu" | "wecom" | "telegram" | "cursor" | "kimiCode" | "codebuddy" | "antigravity" | "zcode" | "hermes" | "clockWeather" | "calendarMarks" | "battery" | "centeredClock" | "relay" | "appleMusicLyrics" | "screenshot" | "offWorkCountdown" | "window-topmost" | "externalStorage" | "quickLinks";

/** Where an installed plugin shows up: the Messages page, the Agent page or the collapsed island. */
export type NativePluginKind = "messages" | "agent" | "island";

export type PluginAuthor = { name: string; url: string };

const FLYLIU: PluginAuthor = { name: "flyliu", url: "https://github.com/flyl1u" };
const OWN: readonly PluginAuthor[] = [FLYLIU];

/** Verified community contributors in display order. */
function contributed(...logins: string[]): readonly PluginAuthor[] {
  return logins.map((login) => ({ name: login, url: `https://github.com/${login}` }));
}

/**
 * Credit flyliu for substantial plugin work such as a feature, a major fix, or a security or
 * architecture rewrite. Include historical direct pushes and original work in integration commits.
 * Merging, importing, launch adaptation, re-review or minor fixes alone do not qualify.
 */
function withFlyliu(authors: readonly PluginAuthor[]): readonly PluginAuthor[] {
  return [...authors, FLYLIU];
}

/** The kind of settings page a plugin belongs on. Rules: docs/design/settings.md, "插件设置归类规范（长期）". */
export type PluginSettingsPlacementName = "standalone" | "agentTools" | "messages" | "music";

export type PluginSettingsPlacement = {
  placement: PluginSettingsPlacementName;
  /** Standalone only: an existing page name to keep, instead of `plugin:<id>`. */
  category?: "clockWeather" | "devices" | "battery" | "centeredClock" | "screenshot";
  /** Where the action buttons go when they belong on another page than the settings. */
  actionsPlacement?: PluginSettingsPlacementName;
  /** Host-owned selector for declared audio bindings; not a plugin manifest extension. */
  audioOutputs?: boolean;
};

export type NativePlugin = {
  id: NativePluginId;
  kind: NativePluginKind;
  /** Accent used behind the card's icon glow; a brand colour or a neutral feature colour. */
  accent: string;
  /** Who wrote it, in the order the card shows them: avatar and name, linking to each page. */
  authors: readonly PluginAuthor[];
  /** Where its settings show up while it is installed and on; null when it has none. Required. */
  settings: PluginSettingsPlacement | null;
  /**
   * Taken out of the market: the card shows only while the plugin is installed, so whoever has it
   * keeps it (and can remove it), and nobody new can install it.
   */
  delisted?: true;
};

const MESSAGES = { placement: "messages" } as const;
const AGENT_TOOLS = { placement: "agentTools" } as const;

export const NATIVE_PLUGINS: readonly NativePlugin[] = [
  // Delisted 2026-12-03 (owner): the clock in the middle of the collapsed island is no longer offered.
  { id: "centeredClock", kind: "island", accent: "#b8a5ff", authors: contributed("SeanWang114514"), settings: { placement: "standalone", category: "centeredClock" }, delisted: true },
  { id: "relay", kind: "agent", accent: "#82b7b4", authors: withFlyliu(contributed("yiumanlenong")), settings: AGENT_TOOLS },
  { id: "appleMusicLyrics", kind: "island", accent: "#f36a87", authors: contributed("YTC0408"), settings: { placement: "music" } },
  { id: "window-topmost", kind: "island", accent: "#69a6e5", authors: contributed("Philipfanw"), settings: { placement: "standalone" } },
  { id: "screenshot", kind: "island", accent: "#7c9cff", authors: withFlyliu(contributed("Philipfanw", "lingwateryang")), settings: { placement: "standalone", category: "screenshot" } },
  { id: "dingtalk", kind: "messages", accent: "#0089ff", authors: OWN, settings: MESSAGES },
  { id: "feishu", kind: "messages", accent: "#3370ff", authors: OWN, settings: MESSAGES },
  { id: "wecom", kind: "messages", accent: "#0082f0", authors: OWN, settings: MESSAGES },
  { id: "telegram", kind: "messages", accent: "#2aabee", authors: contributed("baiyu0111"), settings: MESSAGES },
  { id: "cursor", kind: "agent", accent: "#c9c7c0", authors: OWN, settings: AGENT_TOOLS },
  { id: "kimiCode", kind: "agent", accent: "#8a8a8a", authors: OWN, settings: AGENT_TOOLS },
  { id: "codebuddy", kind: "agent", accent: "#6c4dff", authors: withFlyliu(contributed("yiumanlenong")), settings: AGENT_TOOLS },
  { id: "antigravity", kind: "agent", accent: "#6dc487", authors: withFlyliu(contributed("qorixkk")), settings: AGENT_TOOLS },
  { id: "zcode", kind: "agent", accent: "#7c8592", authors: OWN, settings: AGENT_TOOLS },
  { id: "hermes", kind: "agent", accent: "#b9a6ff", authors: OWN, settings: AGENT_TOOLS },
  { id: "calendarMarks", kind: "island", accent: "#f29389", authors: withFlyliu(contributed("gyl-coding", "yiumanlenong")), settings: null },
  { id: "clockWeather", kind: "island", accent: "#63b9b6", authors: OWN, settings: { placement: "standalone", category: "clockWeather" } },
  { id: "battery", kind: "island", accent: "#8fd9a8", authors: withFlyliu(contributed("QXiaoLingShang")), settings: { placement: "standalone", category: "battery" } },
  { id: "offWorkCountdown", kind: "island", accent: "#f0a35e", authors: contributed("yiumanlenong", "Miruku-H"), settings: { placement: "standalone" } },
  { id: "externalStorage", kind: "island", accent: "#6fb6a8", authors: contributed("ChenWooong"), settings: { placement: "standalone" } },
  { id: "quickLinks", kind: "island", accent: "#5fa8e8", authors: contributed("ChenWooong"), settings: { placement: "standalone" } },
];

export const PACKAGED_MARKET_PLUGINS = [
  { id: "minimax", accent: "#0f9ef0", authors: withFlyliu(contributed("YTC0408")), settings: AGENT_TOOLS },
  { id: "doubao-sessions", accent: "#64a8ff", authors: withFlyliu(contributed("Xiaoye450")), settings: AGENT_TOOLS },
  { id: "device-battery", accent: "#54bbaf", authors: withFlyliu(contributed("Anobod1119", "SeanWang114514")),
    settings: { placement: "standalone", category: "devices" } },
  { id: "eye-care", accent: "#e796a8", authors: contributed("zloghs"),
    settings: { placement: "standalone" } },
  { id: "wireless-battery", accent: "#4ea7c1", authors: contributed("zloghs"),
    settings: { placement: "standalone", audioOutputs: true } },
] as const satisfies readonly { id: string; accent: string; authors: readonly PluginAuthor[]; settings: PluginSettingsPlacement | null }[];

export type PackagedMarketId = (typeof PACKAGED_MARKET_PLUGINS)[number]["id"];
export type MarketPluginId = NativePluginId | PackagedMarketId;

// Temporarily retain market cards without offering new installations for a release.
export const COMING_SOON_MARKET_IDS: readonly PackagedMarketId[] = [];

const approvedPackages = new Set(marketPackageIds);
export const MARKET_PACKAGES = PACKAGED_MARKET_PLUGINS.filter(({ id }) => approvedPackages.has(id));

export const NATIVE_PLUGIN_IDS: readonly NativePluginId[] = NATIVE_PLUGINS.map((plugin) => plugin.id);

export function isNativePluginId(value: unknown): value is NativePluginId {
  return typeof value === "string" && (NATIVE_PLUGIN_IDS as readonly string[]).includes(value);
}
