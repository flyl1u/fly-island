// Pure search-engine definitions. The node tests load this file directly, so it must not import
// React, Tauri or the DOM. The switcher shows the engine's name as text, so no logo is involved.

import type { CustomSearchEngine, SearchEngineId } from "./types.ts";

export const SEARCH_ENGINE_IDS: readonly SearchEngineId[] = ["bing", "baidu", "google"];
export const DEFAULT_SEARCH_ENGINE: SearchEngineId = "bing";
export const CUSTOM_SEARCH_ENGINES_MAX = 10;
export const CUSTOM_SEARCH_ENGINE_NAME_MAX = 16;
export const CUSTOM_SEARCH_ENGINE_TEMPLATE_MAX = 2048;
/** The placeholder a custom search URL puts where the encoded query goes. */
export const SEARCH_QUERY_PLACEHOLDER = "%s";

/** The query parameter each engine expects, so a plain phrase can be handed to its site. */
const QUERY_KEYS: Readonly<Record<SearchEngineId, string>> = {
  bing: "q",
  baidu: "wd",
  google: "q",
};

const SEARCH_URLS: Readonly<Record<SearchEngineId, string>> = {
  bing: "https://www.bing.com/search",
  baidu: "https://www.baidu.com/s",
  google: "https://www.google.com/search",
};

/** True for one of the built-in engine ids. */
export function isSearchEngineId(value: unknown): value is SearchEngineId {
  return typeof value === "string" && SEARCH_ENGINE_IDS.includes(value as SearchEngineId);
}

/**
 * A saved engine selection stays only when it names a built-in engine or a custom engine that
 * still exists; anything else falls back to Bing.
 */
export function normalizeSearchEngine(
  value: unknown,
  customs: readonly CustomSearchEngine[] = [],
): string {
  if (typeof value === "string") {
    if (isSearchEngineId(value)) return value;
    if (customs.some((engine) => engine.id === value)) return value;
  }
  return DEFAULT_SEARCH_ENGINE;
}

export function newCustomSearchEngineId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return `se-${crypto.randomUUID()}`;
  return `ql-se-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function normalizeCustomSearchEngineName(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, CUSTOM_SEARCH_ENGINE_NAME_MAX) : "";
}

/**
 * Accepts an http(s) URL template that contains %s (or {query}, rewritten to %s) for the search
 * phrase. Anything else, including other schemes and templates without a placeholder, is rejected.
 */
export function normalizeCustomSearchEngineTemplate(value: unknown): string {
  if (typeof value !== "string") return "";
  let template = value.trim();
  if (!template || template.length > CUSTOM_SEARCH_ENGINE_TEMPLATE_MAX) return "";
  template = template.replace(/\{query\}/g, SEARCH_QUERY_PLACEHOLDER);
  if (!template.includes(SEARCH_QUERY_PLACEHOLDER)) return "";
  if (!/^https?:\/\//i.test(template)) return "";
  try {
    const probe = template.split(SEARCH_QUERY_PLACEHOLDER).join("query");
    const url = new URL(probe);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || !url.hostname) return "";
  } catch {
    return "";
  }
  return template;
}

/** Builds a validated custom engine, or null when the name or template is unusable. */
export function makeCustomSearchEngine(name: unknown, template: unknown): CustomSearchEngine | null {
  const cleanName = normalizeCustomSearchEngineName(name);
  const cleanTemplate = normalizeCustomSearchEngineTemplate(template);
  if (!cleanName || !cleanTemplate) return null;
  return { id: newCustomSearchEngineId(), name: cleanName, template: cleanTemplate };
}

/** Tolerates corrupt storage: bad entries are dropped, ids and templates deduplicated, at most ten. */
export function normalizeCustomSearchEngines(value: unknown): CustomSearchEngine[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set<string>();
  const templates = new Set<string>();
  const engines: CustomSearchEngine[] = [];
  for (const item of value) {
    if (engines.length >= CUSTOM_SEARCH_ENGINES_MAX) break;
    if (item === null || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const name = normalizeCustomSearchEngineName(raw.name);
    const template = normalizeCustomSearchEngineTemplate(raw.template);
    if (!name || !template || templates.has(template)) continue;
    let id = typeof raw.id === "string" ? raw.id.trim().slice(0, 100) : "";
    if (!id || ids.has(id)) id = newCustomSearchEngineId();
    if (ids.has(id)) continue;
    ids.add(id);
    templates.add(template);
    engines.push({ id, name, template });
  }
  return engines;
}

/**
 * Builds a search URL from a phrase. Built-ins keep their own query parameter; a custom engine's
 * template has every %s replaced with the encoded phrase. An empty phrase gives the home page.
 */
export function buildSearchUrl(
  engine: string,
  query: string,
  customs: readonly CustomSearchEngine[] = [],
): string {
  const phrase = query.trim();
  const custom = customs.find((item) => item.id === engine);
  if (custom) return custom.template.split(SEARCH_QUERY_PLACEHOLDER).join(encodeURIComponent(phrase));
  const builtin: SearchEngineId = isSearchEngineId(engine) ? engine : DEFAULT_SEARCH_ENGINE;
  if (!phrase) return SEARCH_URLS[builtin];
  return `${SEARCH_URLS[builtin]}?${QUERY_KEYS[builtin]}=${encodeURIComponent(phrase)}`;
}
