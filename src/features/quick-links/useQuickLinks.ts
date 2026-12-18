import { useSyncExternalStore } from "react";
import {
  QUICK_LINK_TABS_MAX, QUICK_LINKS_MAX, newQuickLinkId, newQuickLinkTabId, normalizeQuickLinkTabName,
  normalizeQuickLinkUrl, quickLinkSaveIssue, reconcileQuickLinks, reorderQuickLinksInTab, transferQuickLinkToTab,
} from "./quickLinks.ts";
import {
  CUSTOM_SEARCH_ENGINES_MAX, DEFAULT_SEARCH_ENGINE, isSearchEngineId,
  makeCustomSearchEngine, normalizeSearchEngine,
} from "./searchEngines.ts";
import {
  loadQuickLinks, saveQuickLinks, QUICK_LINKS_KEY,
  loadQuickLinkTabs, saveQuickLinkTabs, QUICK_LINKS_TABS_KEY,
  loadQuickLinksActiveTab, saveQuickLinksActiveTab, QUICK_LINKS_ACTIVE_TAB_KEY,
  loadQuickLinksSearchEngine, saveQuickLinksSearchEngine, QUICK_LINKS_SEARCH_ENGINE_KEY,
  loadCustomSearchEngines, saveCustomSearchEngines, QUICK_LINKS_CUSTOM_ENGINES_KEY,
  loadQuickLinksOrderUnlocked, saveQuickLinksOrderUnlocked, QUICK_LINKS_ORDER_UNLOCKED_KEY,
  loadQuickLinksNamesHidden, saveQuickLinksNamesHidden, QUICK_LINKS_NAMES_HIDDEN_KEY,
} from "./storage.ts";
import type { CustomSearchEngine, QuickLink, QuickLinkTab } from "./types.ts";

// One cached snapshot per window; settings and the island stay in step across windows.
let current: QuickLink[] | null = null;
let tabs: QuickLinkTab[] | null = null;
let activeTab: string | null = null;
let engine: string | null = null;
let customEngines: CustomSearchEngine[] | null = null;
let unlocked: boolean | null = null;
let namesHidden: boolean | null = null;
let editingId: string | null = null;
let editorHeight: number | null = null;
/** An unsaved link being composed on the island; it shares the editing slot with stored links. */
let draft: QuickLink | null = null;
const listeners = new Set<() => void>();
const noopSubscribe = () => () => {};
const EMPTY_LINKS: QuickLink[] = [];
const EMPTY_TABS: QuickLinkTab[] = [];

function tabsSnapshot(): QuickLinkTab[] {
  return tabs ??= loadQuickLinkTabs();
}

function snapshot(): QuickLink[] {
  return current ??= reconcileQuickLinks(loadQuickLinks(), tabsSnapshot());
}

function activeSnapshot(): string {
  const list = tabsSnapshot();
  const saved = activeTab ??= loadQuickLinksActiveTab();
  return list.some((tab) => tab.id === saved) ? saved : list[0].id;
}

function customEnginesSnapshot(): CustomSearchEngine[] {
  return customEngines ??= loadCustomSearchEngines();
}

function engineSnapshot(): string {
  return engine ??= loadQuickLinksSearchEngine(customEnginesSnapshot());
}

function unlockedSnapshot(): boolean {
  return unlocked ??= loadQuickLinksOrderUnlocked();
}

function namesHiddenSnapshot(): boolean {
  return namesHidden ??= loadQuickLinksNamesHidden();
}

// Disabled subscribers get stable empty snapshots and no global listeners or storage reads.
const emptyLinks = () => EMPTY_LINKS;
const emptyTabs = () => EMPTY_TABS;
const emptyActiveTab = () => "";
const emptyEditing = () => null;
const emptyEditorHeight = () => null;

function notify() {
  listeners.forEach((listener) => listener());
}

function reread() {
  const nextTabs = loadQuickLinkTabs();
  const nextLinks = reconcileQuickLinks(loadQuickLinks(), nextTabs);
  const nextActiveRaw = loadQuickLinksActiveTab();
  const nextActive = nextTabs.some((tab) => tab.id === nextActiveRaw) ? nextActiveRaw : nextTabs[0].id;
  const nextCustom = loadCustomSearchEngines();
  const nextEngine = loadQuickLinksSearchEngine(nextCustom);
  const nextUnlocked = loadQuickLinksOrderUnlocked();
  const nextNamesHidden = loadQuickLinksNamesHidden();
  const linksChanged = JSON.stringify(current) !== JSON.stringify(nextLinks);
  const tabsChanged = JSON.stringify(tabs) !== JSON.stringify(nextTabs);
  const activeChanged = activeTab !== nextActive;
  const customChanged = JSON.stringify(customEngines) !== JSON.stringify(nextCustom);
  const engineChanged = engine !== nextEngine;
  const unlockedChanged = unlocked !== nextUnlocked;
  const namesHiddenChanged = namesHidden !== nextNamesHidden;
  if (!linksChanged && !tabsChanged && !activeChanged && !customChanged && !engineChanged
    && !unlockedChanged && !namesHiddenChanged) return;
  current = nextLinks;
  tabs = nextTabs;
  activeTab = nextActive;
  customEngines = nextCustom;
  engine = nextEngine;
  unlocked = nextUnlocked;
  namesHidden = nextNamesHidden;
  notify();
}

function onStorage(event: StorageEvent) {
  if (
    event.key === null
    || event.key === QUICK_LINKS_KEY
    || event.key === QUICK_LINKS_TABS_KEY
    || event.key === QUICK_LINKS_ACTIVE_TAB_KEY
    || event.key === QUICK_LINKS_SEARCH_ENGINE_KEY
    || event.key === QUICK_LINKS_CUSTOM_ENGINES_KEY
    || event.key === QUICK_LINKS_ORDER_UNLOCKED_KEY
    || event.key === QUICK_LINKS_NAMES_HIDDEN_KEY
  ) reread();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", reread);
    document.documentElement.addEventListener("pointerenter", reread);
    reread();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", reread);
      document.documentElement.removeEventListener("pointerenter", reread);
    }
  };
}

export function useQuickLinks(enabled = true) {
  return { links: useSyncExternalStore(enabled ? subscribe : noopSubscribe, enabled ? snapshot : emptyLinks, enabled ? snapshot : emptyLinks) };
}

export function useQuickLinkTabs(enabled = true) {
  return useSyncExternalStore(enabled ? subscribe : noopSubscribe, enabled ? tabsSnapshot : emptyTabs, enabled ? tabsSnapshot : emptyTabs);
}

export function useQuickLinkActiveTab(enabled = true) {
  return useSyncExternalStore(enabled ? subscribe : noopSubscribe, enabled ? activeSnapshot : emptyActiveTab, enabled ? activeSnapshot : emptyActiveTab);
}

export function useQuickLinksSearchEngine() {
  return useSyncExternalStore(subscribe, engineSnapshot, engineSnapshot);
}

export function useCustomSearchEngines() {
  return useSyncExternalStore(subscribe, customEnginesSnapshot, customEnginesSnapshot);
}

export function useQuickLinksOrderUnlocked() {
  return useSyncExternalStore(subscribe, unlockedSnapshot, unlockedSnapshot);
}

export function useQuickLinksNamesHidden() {
  return useSyncExternalStore(subscribe, namesHiddenSnapshot, namesHiddenSnapshot);
}

function commit(links: readonly QuickLink[]): boolean {
  const saved = saveQuickLinks(links);
  reread();
  return saved;
}

export type QuickLinkSaveResult = "ok" | "invalid-url" | "duplicate-url" | "full" | "storage";

export function addQuickLink(link: QuickLink, tabId?: string): QuickLinkSaveResult {
  const links = snapshot();
  const target = normalizeQuickLinkUrl(link.url);
  const issue = quickLinkSaveIssue(links, { id: link.id, url: target }, true);
  if (issue) return issue;
  const list = tabsSnapshot();
  const wanted = tabId ?? link.tab;
  const tab = wanted && list.some((item) => item.id === wanted) ? wanted : list[0].id;
  return commit([...links, { ...link, url: target, tab }]) ? "ok" : "storage";
}

export function updateQuickLink(link: QuickLink): QuickLinkSaveResult {
  const links = snapshot();
  const target = normalizeQuickLinkUrl(link.url);
  const issue = quickLinkSaveIssue(links, { id: link.id, url: target }, false);
  if (issue) return issue;
  const next = links.map((item) => item.id === link.id
    ? { ...item, ...link, url: target, tab: link.tab ?? item.tab }
    : item);
  return commit(next) ? "ok" : "storage";
}

export function removeQuickLink(id: string): boolean {
  if (editingId === id) setQuickLinksEditing(null);
  return commit(snapshot().filter((link) => link.id !== id));
}

/** Moves one link within its own tab; a move that changes nothing leaves storage untouched. */
export function moveQuickLink(id: string, toIndex: number): boolean {
  const links = snapshot();
  const link = links.find((item) => item.id === id);
  if (!link) return false;
  const next = reorderQuickLinksInTab(links, tabsSnapshot(), id, toIndex);
  return next === links ? true : commit(next);
}

/** Moves one link into another tab (at its end); already-there is a no-op without a write. */
export function moveQuickLinkToTab(id: string, tabId: string): boolean {
  const links = snapshot();
  const next = transferQuickLinkToTab(links, tabsSnapshot(), id, tabId);
  return next === links ? true : commit(next);
}

/** Adds one unnamed tab (named by its fallback label) and makes it the active tab. */
export function addQuickLinkTab(): string | null {
  const list = tabsSnapshot();
  if (list.length >= QUICK_LINK_TABS_MAX) return null;
  const tab: QuickLinkTab = { id: newQuickLinkTabId(), name: "" };
  const next = [...list, tab];
  if (!saveQuickLinkTabs(next)) return null;
  tabs = next;
  saveQuickLinksActiveTab(tab.id);
  activeTab = tab.id;
  notify();
  return tab.id;
}

/** Renames a tab; an empty name falls back to the positional label. */
export function renameQuickLinkTab(id: string, name: string): boolean {
  const list = tabsSnapshot();
  const index = list.findIndex((tab) => tab.id === id);
  if (index < 0) return false;
  const clean = normalizeQuickLinkTabName(name);
  if (list[index].name === clean) return true;
  const next = list.map((tab, position) => position === index ? { ...tab, name: clean } : tab);
  if (!saveQuickLinkTabs(next)) return false;
  tabs = next;
  notify();
  return true;
}

/**
 * Removes one tab beyond the first and moves its links to the first tab, in their saved order.
 * Deleting the first tab or the last remaining tab is refused.
 */
export function removeQuickLinkTab(id: string): boolean {
  const list = tabsSnapshot();
  if (list.length <= 1 || list[0].id === id) return false;
  if (!list.some((tab) => tab.id === id)) return false;
  const previousActive = activeSnapshot();
  const nextTabs = list.filter((tab) => tab.id !== id);
  const first = nextTabs[0].id;
  const nextLinks = snapshot().map((link) => link.tab === id ? { ...link, tab: first } : link);
  if (!saveQuickLinkTabs(nextTabs)) return false;
  if (!saveQuickLinks(nextLinks)) {
    saveQuickLinkTabs(list);
    return false;
  }
  tabs = nextTabs;
  current = nextLinks;
  const nextActive = previousActive === id ? first : previousActive;
  if (previousActive === id) saveQuickLinksActiveTab(first);
  activeTab = nextActive;
  notify();
  return true;
}

export function setQuickLinkActiveTab(id: string): boolean {
  const list = tabsSnapshot();
  const next = list.some((tab) => tab.id === id) ? id : list[0].id;
  if (next === activeSnapshot()) return true;
  const saved = saveQuickLinksActiveTab(next);
  if (!saved) return false;
  activeTab = next;
  notify();
  return true;
}

export function setQuickLinksSearchEngine(value: string): boolean {
  if (!isSearchEngineId(value) && !customEnginesSnapshot().some((item) => item.id === value)) return false;
  const saved = saveQuickLinksSearchEngine(value);
  if (saved) {
    engine = value;
    notify();
  }
  return saved;
}

/** Adds a custom engine and makes it the selected one; null when invalid or the list is full. */
export function addCustomSearchEngine(name: string, template: string): CustomSearchEngine | null {
  const list = customEnginesSnapshot();
  if (list.length >= CUSTOM_SEARCH_ENGINES_MAX) return null;
  const created = makeCustomSearchEngine(name, template);
  if (!created) return null;
  const next = [...list, created];
  if (!saveCustomSearchEngines(next)) return null;
  customEngines = next;
  if (saveQuickLinksSearchEngine(created.id)) engine = created.id;
  else engine = normalizeSearchEngine(engineSnapshot(), next);
  notify();
  return created;
}

/** Removes a custom engine; selecting it falls back to the default built-in engine. */
export function removeCustomSearchEngine(id: string): boolean {
  const list = customEnginesSnapshot();
  const next = list.filter((item) => item.id !== id);
  if (next.length === list.length) return false;
  if (!saveCustomSearchEngines(next)) return false;
  if (engineSnapshot() === id) {
    if (!saveQuickLinksSearchEngine(DEFAULT_SEARCH_ENGINE)) {
      saveCustomSearchEngines(list);
      return false;
    }
    engine = DEFAULT_SEARCH_ENGINE;
  }
  customEngines = next;
  notify();
  return true;
}

export function setQuickLinksOrderUnlocked(value: boolean): boolean {
  const saved = saveQuickLinksOrderUnlocked(value);
  if (saved) {
    unlocked = value;
    notify();
  }
  return saved;
}

export function setQuickLinksNamesHidden(value: boolean): boolean {
  const saved = saveQuickLinksNamesHidden(value);
  if (saved) {
    namesHidden = value;
    notify();
  }
  return saved;
}

// The id being edited is window-local UI state, not persisted. The island reads it to size itself.
function editingSnapshot(): string | null {
  return editingId;
}

export function useQuickLinksEditing(enabled = true) {
  return useSyncExternalStore(enabled ? subscribe : noopSubscribe, enabled ? editingSnapshot : emptyEditing, enabled ? editingSnapshot : emptyEditing);
}

// A draft is only ever visible while it owns the editing slot, so closing the editor discards it.
function draftSnapshot(): QuickLink | null {
  return editingId !== null && draft !== null && draft.id === editingId ? draft : null;
}

export function useQuickLinkDraft(): QuickLink | null {
  return useSyncExternalStore(subscribe, draftSnapshot, draftSnapshot);
}

/** Opens the editor on a new unsaved link for `tabId` (or the active tab); null at the cap. */
export function startQuickLinkDraft(tabId?: string): QuickLink | null {
  if (snapshot().length >= QUICK_LINKS_MAX) return null;
  const list = tabsSnapshot();
  const tab = tabId && list.some((item) => item.id === tabId) ? tabId : activeSnapshot();
  const next: QuickLink = { id: newQuickLinkId(), name: "", url: "", icon: { source: "letter" }, tab };
  draft = next;
  editingId = next.id;
  notify();
  return next;
}

export function setQuickLinksEditing(id: string | null) {
  const kept = id !== null && draft !== null && draft.id === id ? draft : null;
  if (editingId === id && draft === kept) return;
  editingId = id;
  draft = kept;
  notify();
}

// The open editor's measured height is window-local UI state too: the island grows to fit it.
function editorHeightSnapshot(): number | null {
  return editorHeight;
}

export function useQuickLinkEditorHeight(enabled = true) {
  return useSyncExternalStore(enabled ? subscribe : noopSubscribe, enabled ? editorHeightSnapshot : emptyEditorHeight, enabled ? editorHeightSnapshot : emptyEditorHeight);
}

export function setQuickLinkEditorHeight(value: number | null) {
  const next = value === null ? null : Math.max(0, Math.ceil(value));
  if (editorHeight === next) return;
  editorHeight = next;
  notify();
}
