import { readJson, writeJson } from "../../lib/storage.ts";
import {
  DEFAULT_LOCAL_PREFERENCES, type LocalPreferences,
} from "./types.ts";
import { EXTERNAL_SORT_KEYS, EXTERNAL_VIEWS, type ExternalSortKey, type ExternalView } from "../external-storage/types.ts";

/** New localStorage keys owned by the Disk Management plugin. */
export const LOCAL_PREFERENCES_KEY = "fly-island-local-disk-preferences";
export const DISK_TAB_KEY = "fly-island-disk-management-tab";

export const LOCAL_STORAGE_KEYS: readonly string[] = [LOCAL_PREFERENCES_KEY, DISK_TAB_KEY];

export type DiskTab = "local" | "external";

export function normalizePreferences(value: unknown): LocalPreferences {
  if (!value || typeof value !== "object") return { ...DEFAULT_LOCAL_PREFERENCES };
  const candidate = value as Partial<LocalPreferences>;
  const maxRows = typeof candidate.maxRows === "number" && Number.isFinite(candidate.maxRows)
    ? Math.min(20, Math.max(3, Math.round(candidate.maxRows)))
    : DEFAULT_LOCAL_PREFERENCES.maxRows;
  const view = EXTERNAL_VIEWS.includes(candidate.view as ExternalView)
    ? (candidate.view as ExternalView)
    : DEFAULT_LOCAL_PREFERENCES.view;
  const sortKey = EXTERNAL_SORT_KEYS.includes(candidate.sortKey as ExternalSortKey)
    ? (candidate.sortKey as ExternalSortKey)
    : DEFAULT_LOCAL_PREFERENCES.sortKey;
  return {
    maxRows,
    view,
    sortKey,
    sortAsc: typeof candidate.sortAsc === "boolean" ? candidate.sortAsc : DEFAULT_LOCAL_PREFERENCES.sortAsc,
  };
}

export function loadPreferences(): LocalPreferences {
  return normalizePreferences(readJson(LOCAL_PREFERENCES_KEY));
}

export function savePreferences(preferences: LocalPreferences): void {
  writeJson(LOCAL_PREFERENCES_KEY, normalizePreferences(preferences));
}

export function loadDiskTab(): DiskTab {
  return readJson(DISK_TAB_KEY) === "external" ? "external" : "local";
}

export function saveDiskTab(tab: DiskTab): void {
  writeJson(DISK_TAB_KEY, tab);
}

/** In-document tab state: `storage` events do not fire for our own writes. */
let currentTab: DiskTab = loadDiskTab();
const tabListeners = new Set<() => void>();

export function getDiskTab(): DiskTab {
  return currentTab;
}

export function subscribeDiskTab(listener: () => void): () => void {
  tabListeners.add(listener);
  return () => { tabListeners.delete(listener); };
}

export function setDiskTab(tab: DiskTab): void {
  if (currentTab === tab) return;
  currentTab = tab;
  saveDiskTab(tab);
  tabListeners.forEach((listener) => listener());
}

/** Whether the drives beyond the first four (two 2-column rows) are unfolded. */
let drivesExpanded = false;
const expandListeners = new Set<() => void>();

export function getDrivesExpanded(): boolean {
  return drivesExpanded;
}

export function subscribeDrivesExpanded(listener: () => void): () => void {
  expandListeners.add(listener);
  return () => { expandListeners.delete(listener); };
}

export function setDrivesExpanded(expanded: boolean): void {
  if (drivesExpanded === expanded) return;
  drivesExpanded = expanded;
  expandListeners.forEach((listener) => listener());
}
