import { createElement, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { I18nProvider, useLocale } from "../../i18n";
import type { SettingsCategory } from "./categories";
import { searchSettings, type SettingsSearchEntry } from "./settingsSearch";

/** Where a picked result should land: the page, and the group or row to bring into view. */
export type SettingsSearchTarget = {
  category: SettingsCategory;
  kind: SettingsSearchEntry["kind"];
  title: string;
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
  renderPage: (category: SettingsCategory) => ReactNode;
  categories: readonly SettingsCategory[];
  titleFor: (category: SettingsCategory) => string;
  /** Built from these props; a new value rebuilds the index, so a module switched on is found. */
  revision?: unknown;
  onOpen: (target: SettingsSearchTarget) => void;
};

/**
 * The index comes from rendering each page once on the server renderer, which runs no effects:
 * the labels are exactly the ones on screen today, and a new row needs no separate declaration.
 * It is built on first use and kept for the session; a language switch builds it again.
 */
async function buildIndex(
  renderPage: (category: SettingsCategory) => ReactNode,
  categories: readonly SettingsCategory[],
  titleFor: (category: SettingsCategory) => string,
): Promise<SettingsSearchEntry[]> {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const entries: SettingsSearchEntry[] = [];

  for (const category of categories) {
    const pageTitle = titleFor(category).trim();
    if (!pageTitle) continue;
    entries.push({ id: `page:${category}`, kind: "page", category, title: pageTitle });

    let markup = "";
    try {
      markup = renderToStaticMarkup(createElement(I18nProvider, null, renderPage(category)));
    } catch (error) {
      console.error(`Failed to index the ${category} settings page`, error);
      continue;
    }

    const doc = new DOMParser().parseFromString(markup, "text/html");
    const seen = new Set<string>();
    for (const group of doc.querySelectorAll(".settings-group")) {
      const groupTitle = textOf(group.querySelector(".settings-group__title"));
      if (groupTitle && !seen.has(`group:${groupTitle}`)) {
        seen.add(`group:${groupTitle}`);
        entries.push({ id: `group:${category}:${groupTitle}`, kind: "group", category, title: groupTitle });
      }
      for (const row of group.querySelectorAll(".settings-row")) {
        const title = textOf(row.querySelector(".settings-row__title"));
        if (!title || seen.has(`row:${groupTitle}:${title}`)) continue;
        seen.add(`row:${groupTitle}:${title}`);
        entries.push({
          id: `row:${category}:${groupTitle}:${title}`,
          kind: "row",
          category,
          title,
          group: groupTitle || undefined,
        });
      }
    }
  }

  return entries;
}

function textOf(node: Element | null) {
  return node?.textContent?.replace(/\s+/g, " ").trim() ?? "";
}

/** The search field, its results and the keyboard state, shared by the sidebar and the panel. */
export function useSettingsSearch({ renderPage, categories, titleFor, revision, onOpen }: SettingsSearchOptions): SettingsSearchController {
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

  const searching = query.trim().length > 0;
  const stale = index?.locale !== locale || index.revision !== revision;

  useEffect(() => {
    if (!searching || (index?.locale === locale && index.revision === revision)) return;
    let cancelled = false;
    void buildIndex(renderRef.current, categoriesRef.current, titleRef.current)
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
    onOpen({ category: entry.category, kind: entry.kind, title: entry.title });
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
