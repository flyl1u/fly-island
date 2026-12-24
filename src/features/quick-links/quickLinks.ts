// Pure validation and normalization for the quick-links plugin. The node tests load this file
// directly, so it must not import React, Tauri or the DOM.

import { moveItem } from "../../utils/order.ts";
import type { QuickLink, QuickLinkIcon, QuickLinkIconSource, QuickLinkTab } from "./types.ts";

export const QUICK_LINK_NAME_MAX = 40;
export const QUICK_LINK_URL_MAX = 2048;
export const QUICK_LINK_DESCRIPTION_MAX = 120;
export const QUICK_LINK_ICON_VALUE_MAX = 400000;
/** Uploaded-picture inputs the picker and reader accept; anything else is refused up front. */
export const QUICK_LINK_UPLOAD_MIME_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
export const QUICK_LINK_UPLOAD_BYTES_MAX = 8 * 1024 * 1024;
export const QUICK_LINK_UPLOAD_DIMENSION_MAX = 8192;
export const QUICK_LINKS_MAX = 30;
export const QUICK_LINKS_PER_ROW = 5;
/** The grid grows to three rows before it scrolls; rows beyond this stay inside that window. */
export const QUICK_LINKS_VISIBLE_ROWS = 3;
export const QUICK_LINK_TABS_MAX = 6;
export const QUICK_LINK_TAB_NAME_MAX = 4;
/** Six muted pastels, one per tab position, so the pills stay quiet on the island. */
export const QUICK_LINK_TAB_COLORS = ["#7ea6d8", "#7fb99a", "#d9a978", "#a995d1", "#d494a2", "#72b5b0"] as const;
/** First-run tab list: one unnamed tab, whose label comes from the UI language. */
export const DEFAULT_QUICK_LINK_TABS: readonly QuickLinkTab[] = [{ id: "default", name: "" }];

const ICON_SOURCES: readonly QuickLinkIconSource[] = ["letter", "upload"];
/** Uploaded artwork scale bounds: 1 is the default 1:1 square crop, higher zooms in. */
export const QUICK_LINK_UPLOAD_ZOOM_MIN = 1;
export const QUICK_LINK_UPLOAD_ZOOM_MAX = 3;
export const QUICK_LINK_UPLOAD_ZOOM_STEP = 0.05;
/** The first-run palette; a colour is only stored when it is one of these. */
export const QUICK_LINK_PALETTE = ["#ff5a54", "#ff8a3d", "#f5b32b", "#54b56b", "#33b9c6", "#5fa8e8", "#8b7bf0", "#3b3f47", "#d9dde3"] as const;
/** The palette's "no background" choice: stored as this word instead of a colour. */
export const QUICK_LINK_TRANSPARENT = "transparent";

/** First-run links: ordinary public sites, no accounts, no tracking of the user's choices. */
export const DEFAULT_QUICK_LINKS: readonly QuickLink[] = [
  { id: "github", name: "GitHub", url: "https://github.com/", icon: { source: "letter" }, color: "#3b3f47" },
  { id: "baidu", name: "百度", url: "https://www.baidu.com/", icon: { source: "letter" }, color: "#5fa8e8" },
  { id: "docs", name: "腾讯文档", url: "https://docs.qq.com/", icon: { source: "letter" }, color: "#54b56b" },
];

function trimmed(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/**
 * Accepted: http and https URLs, with or without a scheme (a bare host becomes https).
 * Rejected: javascript:, file:, data:, relative paths and anything the URL parser cannot read.
 * Returns "" rather than throwing so callers can show a single validation message.
 */
export function normalizeQuickLinkUrl(value: unknown): string {
  const input = trimmed(value, QUICK_LINK_URL_MAX);
  if (!input) return "";
  // Only infer a port on localhost or dotted hosts, never a numeric scheme payload or userinfo.
  const bareHostPort = /^(?:localhost|(?:[a-z0-9-]+\.)+[a-z0-9-]+):\d+(?=[/?#]|$)/i.test(input);
  const candidate = !bareHostPort && /^[a-z][a-z0-9+.-]*:/i.test(input) ? input : `https://${input}`;
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return "";
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || !url.hostname) return "";
  return url.toString();
}

export function normalizeQuickLinkName(value: unknown, url = ""): string {
  const name = trimmed(value, QUICK_LINK_NAME_MAX);
  if (name) return name;
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

/**
 * A search-box entry that explicitly names an http(s) URL (scheme included) is opened as-is
 * instead of being handed to the search engine: pasting a private or intranet URL must not
 * leak it into a search query. Plain words and bare domains stay search phrases.
 */
export function quickLinkDirectUrl(value: unknown): string {
  const input = trimmed(value, QUICK_LINK_URL_MAX);
  if (!/^https?:\/\//i.test(input)) return "";
  return normalizeQuickLinkUrl(input);
}

/** True when a picked file's MIME type is one of the four accepted raster formats. */
export function isQuickLinkUploadMime(value: unknown): boolean {
  return typeof value === "string"
    && (QUICK_LINK_UPLOAD_MIME_TYPES as readonly string[]).includes(value.toLowerCase());
}

/** A fresh id for a link added in settings; unique enough without a storage migration. */
export function newQuickLinkId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `ql-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** A fresh id for a tab created with the "+" pill. */
export function newQuickLinkTabId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return `tab-${crypto.randomUUID()}`;
  return `ql-tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function normalizeQuickLinkTabName(value: unknown): string {
  return trimmed(value, QUICK_LINK_TAB_NAME_MAX);
}

/**
 * Tolerates missing, corrupt and older tab data: missing or unusable values fall back to the
 * single default tab, repeated ids are dropped and the list never exceeds six tabs.
 */
export function normalizeQuickLinkTabs(value: unknown): QuickLinkTab[] {
  const defaults = () => DEFAULT_QUICK_LINK_TABS.map((tab) => ({ ...tab }));
  if (!Array.isArray(value)) return defaults();
  const ids = new Set<string>();
  const tabs: QuickLinkTab[] = [];
  for (const item of value) {
    if (tabs.length >= QUICK_LINK_TABS_MAX) break;
    if (item === null || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const id = trimmed(raw.id, 100) || newQuickLinkTabId();
    if (ids.has(id)) continue;
    ids.add(id);
    tabs.push({ id, name: normalizeQuickLinkTabName(raw.name) });
  }
  return tabs.length > 0 ? tabs : defaults();
}

/** Label a tab shows: its own name, or the positional fallback ("Common", "Group 2"...). */
export function quickLinkTabDisplayName(
  tab: Pick<QuickLinkTab, "name">,
  index: number,
  fallback: { defaultName: string; groupName: (number: number) => string },
): string {
  return tab.name || (index === 0 ? fallback.defaultName : fallback.groupName(index + 1));
}

/** The tab a link belongs to; a missing or stale reference reads as the first tab. */
export function quickLinkTabIdFor(link: Pick<QuickLink, "tab">, tabs: readonly QuickLinkTab[]): string {
  const list = tabs.length > 0 ? tabs : DEFAULT_QUICK_LINK_TABS;
  const saved = link.tab;
  return saved && list.some((tab) => tab.id === saved) ? saved : list[0].id;
}

/** Copies `links` with every tab reference resolved to an existing tab id. */
export function reconcileQuickLinks(links: readonly QuickLink[], tabs: readonly QuickLinkTab[]): QuickLink[] {
  const list = tabs.length > 0 ? tabs : DEFAULT_QUICK_LINK_TABS;
  return links.map((link) => {
    const tab = quickLinkTabIdFor(link, list);
    return link.tab === tab ? link : { ...link, tab };
  });
}

/** The links on one tab, in saved order; an unknown tab id reads as the first tab. */
export function quickLinksInTab(
  links: readonly QuickLink[],
  tabs: readonly QuickLinkTab[],
  tabId: string,
): QuickLink[] {
  const list = tabs.length > 0 ? tabs : DEFAULT_QUICK_LINK_TABS;
  const target = list.some((tab) => tab.id === tabId) ? tabId : list[0].id;
  return links.filter((link) => quickLinkTabIdFor(link, list) === target);
}

/**
 * Moves one link to `toIndex` within its own tab, leaving the other tabs' links where they are
 * in storage. Returns the same array when nothing moves.
 */
export function reorderQuickLinksInTab(
  links: readonly QuickLink[],
  tabs: readonly QuickLinkTab[],
  id: string,
  toIndex: number,
): QuickLink[] {
  const link = links.find((item) => item.id === id);
  if (!link) return links as QuickLink[];
  const tab = quickLinkTabIdFor(link, tabs);
  const positions: number[] = [];
  links.forEach((item, index) => {
    if (quickLinkTabIdFor(item, tabs) === tab) positions.push(index);
  });
  const group = positions.map((index) => links[index]);
  const moved = moveItem(group, link, toIndex);
  if (moved === group) return links as QuickLink[];
  const next = [...links];
  positions.forEach((position, index) => { next[position] = moved[index]; });
  return next;
}

/**
 * Moves one link into another tab, at the end of its list. Its position in storage becomes the
 * end of the array; the other tabs keep their relative order. Returns the same array when the
 * link is already there or the tab is unknown.
 */
export function transferQuickLinkToTab(
  links: readonly QuickLink[],
  tabs: readonly QuickLinkTab[],
  id: string,
  tabId: string,
): QuickLink[] {
  const list = tabs.length > 0 ? tabs : DEFAULT_QUICK_LINK_TABS;
  if (!list.some((tab) => tab.id === tabId)) return links as QuickLink[];
  const link = links.find((item) => item.id === id);
  if (!link || quickLinkTabIdFor(link, list) === tabId) return links as QuickLink[];
  return [...links.filter((item) => item.id !== id), { ...link, tab: tabId }];
}

export function normalizeQuickLinkColor(value: unknown): string {
  const color = trimmed(value, 12);
  if (color.toLowerCase() === QUICK_LINK_TRANSPARENT) return QUICK_LINK_TRANSPARENT;
  return /^#[0-9a-fA-F]{6}$/.test(color) ? color.toLowerCase() : "";
}

/** Rejects a stored upload that is too long or is not a well-formed base64 raster data URL. */
function validUploadDataUrl(value: unknown): string {
  if (typeof value !== "string" || !value || value.length > QUICK_LINK_ICON_VALUE_MAX) return "";
  const match = /^data:image\/(png|jpeg|webp|gif);base64,([a-z0-9+/]+={0,2})$/i.exec(value);
  if (!match) return "";
  const payload = match[2]!;
  return payload.length % 4 === 0 ? value : "";
}

/** Only a valid image data URL from a picked file is kept as upload; everything else is a letter tile. */
export function normalizeQuickLinkIcon(value: unknown): QuickLinkIcon {
  if (value === null || typeof value !== "object") return { source: "letter" };
  const raw = value as Record<string, unknown>;
  const source = ICON_SOURCES.find((item) => item === raw.source);
  if (source === "letter") {
    // `full` asks the tile to print the whole name, wrapped; anything else is the initial.
    return typeof raw.value === "string" && raw.value.trim() === "full" ? { source, value: "full" } : { source };
  }
  if (source === "upload") {
    const uploaded = validUploadDataUrl(raw.value);
    if (!uploaded) return { source: "letter" };
    const zoom = normalizeQuickLinkUploadZoom(raw.zoom);
    const offsetX = normalizeQuickLinkUploadOffset(raw.offsetX);
    const offsetY = normalizeQuickLinkUploadOffset(raw.offsetY);
    return {
      source, value: uploaded,
      ...(zoom !== 1 ? { zoom } : {}),
      ...(offsetX !== 0 ? { offsetX } : {}),
      ...(offsetY !== 0 ? { offsetY } : {}),
    };
  }
  // Legacy "site"/"glyph" icons and malformed values read as letter tiles.
  return { source: "letter" };
}

/** Uploaded picture scale: clamped to 1..3, rounded to two decimals, bad values read as 1. */
export function normalizeQuickLinkUploadZoom(value: unknown): number {
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(number)) return 1;
  const clamped = Math.min(QUICK_LINK_UPLOAD_ZOOM_MAX, Math.max(QUICK_LINK_UPLOAD_ZOOM_MIN, number));
  return Math.round(clamped * 100) / 100;
}

/** Crop shift along one axis: -1..1 of the available overflow, rounded to three decimals. */
export function normalizeQuickLinkUploadOffset(value: unknown): number {
  const number = typeof value === "number" ? value : NaN;
  if (!Number.isFinite(number) || number === 0) return 0;
  const clamped = Math.min(1, Math.max(-1, number));
  const rounded = Math.round(clamped * 1000) / 1000;
  return rounded === 0 ? 0 : rounded;
}

export function normalizeQuickLinkDescription(value: unknown): string {
  return trimmed(value, QUICK_LINK_DESCRIPTION_MAX);
}

/** True when a letter tile should print the whole name instead of its first character. */
export function quickLinkLetterShowsFullName(link: Pick<QuickLink, "icon">): boolean {
  return link.icon?.source === "letter" && link.icon.value === "full";
}

/** A CJK glyph fills a square; a Latin one advances about 0.6 em. */
function advanceWidth(char: string): number {
  return /[\u0000-\u007f]/.test(char) ? 0.6 : 1;
}

/** Splits the name into `count` lines of roughly equal visual width, never inventing empty ones. */
function balanceLines(chars: string[], count: number): string[] {
  const total = chars.reduce((sum, char) => sum + advanceWidth(char), 0);
  const target = total / count;
  const lines: string[] = [];
  let current = "";
  let weight = 0;
  for (const char of chars) {
    const width = advanceWidth(char);
    const full = current !== "" && weight + width > target + 0.05 && lines.length < count - 1;
    if (full) {
      lines.push(current.trim());
      current = char;
      weight = width;
    } else {
      current += char;
      weight += width;
    }
  }
  if (current.trim()) lines.push(current.trim());
  return lines.length > 0 ? lines : ["?"];
}

/**
 * How a "letter" tile prints the whole name: the type size, and the lines to print with it.
 * The block fills the circle's inscribed square (70% of the edge, matching the 15% padding);
 * more characters mean a smaller face. Latin lines are visually shorter than their em box, so
 * they are allowed a larger face than the same count of square CJK glyphs. Lines are split
 * here rather than by the browser, which otherwise leaves an orphan character on its own row
 * ("Git / Hu / b").
 */
export function quickLinkLetterLayout(size: number, name: string): { fontSize: number; lines: string[] } {
  const chars = [...(name.trim() || "?")];
  const units = Math.max(1, chars.reduce((sum, char) => sum + advanceWidth(char), 0));
  const square = chars.filter((char) => advanceWidth(char) === 1).length / chars.length;
  const box = size * 0.7;
  const visual = 0.8 + 0.2 * square;
  let fitted = 0;
  let best = 1;
  for (const lines of [1, 2, 3, 4]) {
    if (lines > chars.length) break;
    const byWidth = (box * lines) / units;
    const byHeight = box / (lines * visual * 1.06);
    const sizeFor = Math.min(byWidth, byHeight);
    if (sizeFor > fitted + 0.01) {
      fitted = sizeFor;
      best = lines;
    }
  }
  // Floor to a tenth: rounding up would push the block past the circle's inscribed square.
  const fontSize = Math.floor(Math.min(size * 0.46, Math.max(size * 0.13, fitted)) * 10) / 10;
  return { fontSize, lines: balanceLines(chars, best) };
}

/** The size alone, for callers that print on one line. */
export function quickLinkLetterFontSize(size: number, name: string): number {
  return quickLinkLetterLayout(size, name).fontSize;
}

export type QuickLinkSaveIssue = "invalid-url" | "duplicate-url" | "full";

/**
 * Checks a link before any write: invalid URL, duplicate of another saved link (by normalized
 * URL), or a new link past the 30-link cap. Returns null when the save may proceed.
 */
export function quickLinkSaveIssue(
  links: readonly QuickLink[],
  link: Pick<QuickLink, "id" | "url">,
  isNew: boolean,
): QuickLinkSaveIssue | null {
  const target = normalizeQuickLinkUrl(link.url);
  if (!target) return "invalid-url";
  if (isNew && links.length >= QUICK_LINKS_MAX) return "full";
  if (links.some((item) => item.id !== link.id && normalizeQuickLinkUrl(item.url) === target)) {
    return "duplicate-url";
  }
  return null;
}

/** Builds a valid link from draft fields, or null when the URL cannot be opened safely. */
export function makeQuickLink(name: unknown, url: unknown): QuickLink | null {
  const target = normalizeQuickLinkUrl(url);
  if (!target) return null;
  return { id: newQuickLinkId(), name: normalizeQuickLinkName(name, target), url: target, icon: { source: "letter" } };
}

/**
 * Tolerates missing, corrupt and older data. An empty array stays empty: clearing every link is
 * a choice, not corruption. Unknown fields are dropped; ids and URLs are deduplicated.
 */
export function normalizeQuickLinks(value: unknown): QuickLink[] {
  const defaults = () => DEFAULT_QUICK_LINKS.map((link) => ({ ...link, icon: { source: "letter" as const } }));
  if (value === undefined) return defaults();
  if (!Array.isArray(value)) return defaults();
  const ids = new Set<string>();
  const urls = new Set<string>();
  const links: QuickLink[] = [];
  for (const item of value) {
    if (links.length >= QUICK_LINKS_MAX) break;
    if (item === null || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const url = normalizeQuickLinkUrl(raw.url);
    if (!url || urls.has(url)) continue;
    const id = trimmed(raw.id, 100) || newQuickLinkId();
    if (ids.has(id)) continue;
    ids.add(id);
    urls.add(url);
    const link: QuickLink = { id, name: normalizeQuickLinkName(raw.name, url), url, icon: normalizeQuickLinkIcon(raw.icon) };
    const description = normalizeQuickLinkDescription(raw.description);
    if (description) link.description = description;
    const color = normalizeQuickLinkColor(raw.color);
    if (color) link.color = color;
    const tab = trimmed(raw.tab, 100);
    if (tab) link.tab = tab;
    links.push(link);
  }
  return links;
}
