/** Plugins always has an entry; its page follows the release flag. */
const ALL_SETTINGS_CATEGORIES = [
  "general",
  "appearance",
  "sync",
  "todos",
  "music",
  "devices",
  "translation",
  "clipboard",
  "messages",
  "clockWeather",
  "centeredClock",
  "screenshot",
  "battery",
  "agents",
  "agentConnect",
  "plugins",
  "about",
] as const;

/** A page with a fixed name; plugins with a page of their own add `plugin:<id>` ones. */
export type StaticSettingsCategory = (typeof ALL_SETTINGS_CATEGORIES)[number];
export type SettingsCategory = StaticSettingsCategory | `plugin:${string}`;
export const SETTINGS_CATEGORIES = ALL_SETTINGS_CATEGORIES;

export type SettingsGroup = "basics" | "features" | "agents";

/**
 * Sidebar sections: app-wide settings, one page per module (QQ, WeChat and Mail share Messages,
 * the file shelf shares Clipboard), the two AI Agent pages (sessions and alerts, connection). A
 * null label sets Plugins and About apart as the last group of the list, below Connection.
 */
export const SETTINGS_GROUPS: readonly { label: SettingsGroup | null; categories: readonly SettingsCategory[] }[] = [
  { label: "basics", categories: ["general", "appearance", "sync"] },
  // Installed plugins with a page of their own follow at the end of Features (features/plugins/placement.ts).
  { label: "features", categories: ["todos", "music", "translation", "clipboard", "messages"] },
  { label: "agents", categories: ["agents", "agentConnect"] },
  { label: null, categories: ["plugins", "about"] },
];

/** The sidebar groups, with the installed plugin pages at the end of Features. */
export function settingsGroups(pluginCategories: readonly SettingsCategory[] = []) {
  return SETTINGS_GROUPS.map((group) => group.label === "features"
    ? { ...group, categories: [...group.categories, ...pluginCategories] }
    : group);
}

export const DEFAULT_SETTINGS_CATEGORY: SettingsCategory = "general";

/** Pages that were merged into another, by their old name: what the island or a link still asks for. */
const MERGED_CATEGORIES: Readonly<Record<string, SettingsCategory>> = {
  qq: "messages",
  wechat: "messages",
  mail: "messages",
  updates: "about",
  shelf: "clipboard",
  agentAlerts: "agents",
  sounds: "agents",
  agentApprovals: "agents",
  weather: "clockWeather",
};

/** The page a category name opens, old names included; null when there is no such page. */
export function settingsCategoryFor(name: string): SettingsCategory | null {
  if ((SETTINGS_CATEGORIES as readonly string[]).includes(name)) return name as SettingsCategory;
  if (/^plugin:[a-z0-9-]+$/.test(name)) return name as SettingsCategory;
  return MERGED_CATEGORIES[name] ?? null;
}
