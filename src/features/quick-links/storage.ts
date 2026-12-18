import { readJson, readString, writeJson, writeString } from "../../lib/storage.ts";
import { normalizeQuickLinkTabs, normalizeQuickLinks } from "./quickLinks.ts";
import { normalizeCustomSearchEngines, normalizeSearchEngine } from "./searchEngines.ts";
import type { CustomSearchEngine, QuickLink, QuickLinkTab } from "./types.ts";

/** New plugin keys; never reuse or rename an existing fly-island-* key. */
export const QUICK_LINKS_KEY = "fly-island-quick-links";
export const QUICK_LINKS_TABS_KEY = "fly-island-quick-links-tabs";
export const QUICK_LINKS_ACTIVE_TAB_KEY = "fly-island-quick-links-active-tab";
export const QUICK_LINKS_SEARCH_ENGINE_KEY = "fly-island-quick-links-search-engine";
export const QUICK_LINKS_CUSTOM_ENGINES_KEY = "fly-island-quick-links-custom-engines";
export const QUICK_LINKS_ORDER_UNLOCKED_KEY = "fly-island-quick-links-order-unlocked";
export const QUICK_LINKS_NAMES_HIDDEN_KEY = "fly-island-quick-links-names-hidden";

export function loadQuickLinks(): QuickLink[] {
  return normalizeQuickLinks(readJson(QUICK_LINKS_KEY));
}

export function saveQuickLinks(links: readonly QuickLink[]): boolean {
  return writeJson(QUICK_LINKS_KEY, links);
}

export function loadQuickLinkTabs(): QuickLinkTab[] {
  return normalizeQuickLinkTabs(readJson(QUICK_LINKS_TABS_KEY));
}

export function saveQuickLinkTabs(tabs: readonly QuickLinkTab[]): boolean {
  return writeJson(QUICK_LINKS_TABS_KEY, tabs);
}

/** Raw saved active-tab id; the store validates it against the saved tabs. */
export function loadQuickLinksActiveTab(): string {
  return (readString(QUICK_LINKS_ACTIVE_TAB_KEY) ?? "").trim().slice(0, 100);
}

export function saveQuickLinksActiveTab(id: string): boolean {
  return writeString(QUICK_LINKS_ACTIVE_TAB_KEY, id);
}

export function loadCustomSearchEngines(): CustomSearchEngine[] {
  return normalizeCustomSearchEngines(readJson(QUICK_LINKS_CUSTOM_ENGINES_KEY));
}

export function saveCustomSearchEngines(engines: readonly CustomSearchEngine[]): boolean {
  return writeJson(QUICK_LINKS_CUSTOM_ENGINES_KEY, engines);
}

/** Raw saved selection: a built-in id or a custom engine id, resolved against the saved list. */
export function loadQuickLinksSearchEngine(customs: readonly CustomSearchEngine[] = loadCustomSearchEngines()): string {
  return normalizeSearchEngine(readString(QUICK_LINKS_SEARCH_ENGINE_KEY), customs);
}

export function saveQuickLinksSearchEngine(engine: string): boolean {
  return writeString(QUICK_LINKS_SEARCH_ENGINE_KEY, engine);
}

/** Whether the island's order lock is open; locked (false) unless explicitly saved as open. */
export function loadQuickLinksOrderUnlocked(): boolean {
  return readString(QUICK_LINKS_ORDER_UNLOCKED_KEY) === "true";
}

export function saveQuickLinksOrderUnlocked(unlocked: boolean): boolean {
  return writeString(QUICK_LINKS_ORDER_UNLOCKED_KEY, unlocked ? "true" : "false");
}

/** Whether island tiles hide their names (icons only); names are shown unless saved as hidden. */
export function loadQuickLinksNamesHidden(): boolean {
  return readString(QUICK_LINKS_NAMES_HIDDEN_KEY) === "true";
}

export function saveQuickLinksNamesHidden(hidden: boolean): boolean {
  return writeString(QUICK_LINKS_NAMES_HIDDEN_KEY, hidden ? "true" : "false");
}
