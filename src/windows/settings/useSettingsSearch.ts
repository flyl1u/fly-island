import { createElement, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { I18nProvider, useLocale } from "../../i18n";
import type { SettingsCategory } from "./categories";
import { searchSettings, type SettingsSearchEntry } from "./settingsSearch";

/** Where a picked result should land: the page, and the group or row to bring into view. */
export type SettingsSearchTarget = {
  category: SettingsCategory;
  kind: SettingsSearchEntry["kind"];
  title: string;
  anchor?: string;
  rowAnchor?: string;
};

export type SettingsSearchController = {
  query: string;
  searching: boolean;
  loading: boolean;
  results: SettingsSearchEntry[];
  activeIndex: number;
  inputRef: RefObject<HTMLInputElement | null>;
  onChange: (value: string) => void;
  clear: () => void;
  move: (delta: number) => void;
  setActiveIndex: (index: number) => void;
  open: (entry: SettingsSearchEntry) => void;
  openActive: () => void;
  titleFor: (category: SettingsCategory) => string;
};

type SettingsSearchOptions = {
  renderPage: (category: SettingsCategory, indexing?: boolean) => ReactNode;
  categories: readonly SettingsCategory[];
  titleFor: (category: SettingsCategory) => string;
  /** Built from these props; a new value rebuilds the index, so a module switched on is found. */
  revision?: unknown;
  pageKeywords?: Partial<Record<SettingsCategory, readonly string[]>>;
  onOpen: (target: SettingsSearchTarget) => void;
};

/**
 * The index comes from rendering each page once on the server renderer, which runs no effects:
 * the labels are exactly the ones on screen today, and a new row needs no separate declaration.
 * It is built on first use and kept for the session; a language switch builds it again.
 */
async function buildIndex(
  renderPage: SettingsSearchOptions["renderPage"],
  categories: readonly SettingsCategory[],
  titleFor: (category: SettingsCategory) => string,
  pageKeywords?: SettingsSearchOptions["pageKeywords"],
): Promise<SettingsSearchEntry[]> {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const entries: SettingsSearchEntry[] = [];

  for (const category of categories) {
    const pageTitle = titleFor(category).trim();
    if (!pageTitle) continue;
    entries.push({ id: `page:${category}`, kind: "page", category, title: pageTitle, keywords: pageKeywords?.[category] });

    let markup = "";
    try {
      markup = renderToStaticMarkup(createElement(I18nProvider, null, renderPage(category, true)));
    } catch (error) {
      console.error(`Failed to index the ${category} settings page`, error);
      continue;
    }

    const doc = new DOMParser().parseFromString(markup, "text/html");
    const seen = new Set<string>();
    for (const group of doc.querySelectorAll(".settings-group")) {
      const groupTitle = textOf(group.querySelector(".settings-group__title"));
      const anchor = group.getAttribute("data-settings-anchor") ?? undefined;
      const groupKey = anchor ?? groupTitle;
      if (groupTitle && !seen.has(`group:${groupKey}`)) {
        seen.add(`group:${groupKey}`);
        entries.push({ id: `group:${category}:${groupKey}`, kind: "group", category, title: groupTitle, anchor });
      }
      for (const row of group.querySelectorAll(".settings-row, [data-settings-search-title]")) {
        const title = row.getAttribute("data-settings-search-title") ?? textOf(row.querySelector(".settings-row__title"));
        const rowAnchor = row.closest("[data-settings-row]")?.getAttribute("data-settings-row") ?? undefined;
        const rowKey = `row:${groupKey}:${rowAnchor ?? title}`;
        if (!title || seen.has(rowKey)) continue;
        seen.add(rowKey);
        const section = row.closest("[data-settings-section]")?.getAttribute("data-settings-section");
        // On the AI page, even conditional actions and fields inside a dialog are discoverable
        // via their existing row. Other pages retain their title-only index.
        const keywords = anchor ? [
          ...searchLabels(row.closest("[data-settings-search-labels]")),
          textOf(row.querySelector(".settings-row__description")),
          textOf(row.querySelector(".settings-row__control")),
        ].filter(Boolean) : undefined;
        entries.push({
          id: `row:${category}:${groupKey}:${rowAnchor ?? title}`,
          kind: "row",
          category,
          title,
          group: [groupTitle, section].filter(Boolean).join(" · ") || undefined,
          anchor, rowAnchor, keywords,
        });
      }
    }
  }

  return entries;
}

function searchLabels(element: Element | null): string[] {
  const raw = element?.getAttribute("data-settings-search-labels");
  if (!raw) return [];
  try {
    const labels: unknown = JSON.parse(raw);
    return Array.isArray(labels) ? labels.filter((label): label is string => typeof label === "string") : [];
  } catch { return []; }
}

function textOf(node: Element | null) {
  return node?.textContent?.replace(/\s+/g, " ").trim() ?? "";
}

/** The search field, its results and the keyboard state, shared by the sidebar and the panel. */
export function useSettingsSearch({ renderPage, categories, titleFor, revision, pageKeywords, onOpen }: SettingsSearchOptions): SettingsSearchController {
  const { locale } = useLocale();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState<{ locale: string; revision: unknown; entries: SettingsSearchEntry[] } | null>(null);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  // The page tree is rebuilt from the latest props without making the index effect depend on them.
  const renderRef = useRef(renderPage);
  renderRef.current = renderPage;
  const categoriesRef = useRef(categories);
  categoriesRef.current = categories;
  const titleRef = useRef(titleFor);
  titleRef.current = titleFor;
  const keywordsRef = useRef(pageKeywords);
  keywordsRef.current = pageKeywords;

  const searching = query.trim().length > 0;
  const stale = index?.locale !== locale || index.revision !== revision;

  useEffect(() => {
    if (!searching || (index?.locale === locale && index.revision === revision)) return;
    let cancelled = false;
    void buildIndex(renderRef.current, categoriesRef.current, titleRef.current, keywordsRef.current)
      .then((entries) => {
        if (!cancelled) setIndex({ locale, revision, entries });
      })
      .catch((error) => {
        console.error("Failed to index the settings", error);
      });
    return () => {
      cancelled = true;
    };
  }, [searching, index, locale, revision]);

  const results = useMemo(
    () => (index && index.locale === locale && index.revision === revision ? searchSettings(index.entries, query) : []),
    [index, locale, query, revision],
  );
  const activeIndex = Math.min(active, Math.max(results.length - 1, 0));

  const onChange = useCallback((value: string) => {
    setQuery(value);
    setActive(0);
  }, []);

  const clear = useCallback(() => {
    setQuery("");
    setActive(0);
  }, []);

  const move = useCallback((delta: number) => {
    setActive((current) => Math.min(Math.max(current + delta, 0), Math.max(results.length - 1, 0)));
  }, [results.length]);

  const open = useCallback((entry: SettingsSearchEntry) => {
    onOpen({ category: entry.category, kind: entry.kind, title: entry.title, anchor: entry.anchor, rowAnchor: entry.rowAnchor });
    setQuery("");
    setActive(0);
  }, [onOpen]);

  const openActive = useCallback(() => {
    const entry = results[activeIndex];
    if (entry) open(entry);
  }, [activeIndex, open, results]);

  return {
    query,
    searching,
    loading: searching && stale,
    results,
    activeIndex,
    inputRef,
    onChange,
    clear,
    move,
    setActiveIndex: setActive,
    open,
    openActive,
    titleFor,
  };
}
