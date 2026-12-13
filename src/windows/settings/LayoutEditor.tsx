import { useEffect, useRef, type ReactNode } from "react";
import { useCategoryTitle } from "./useCategoryTitle";
import type { SettingsCategory } from "./categories";
import { SettingsSidebar } from "./SettingsSidebar";
import { SettingsSearchField } from "./SettingsSearchField";
import { SettingsSearchResults } from "./SettingsSearchResults";
import type { SettingsSearchController, SettingsSearchTarget } from "./useSettingsSearch";
import { useSettingsContentHeight } from "./useSettingsContentHeight";
import "./LayoutEditor.css";

export function LayoutEditor({
  category,
  titleAction,
  children,
  onCategoryChange,
  onContentHeight,
  search,
  target,
}: {
  category: SettingsCategory;
  /** Page-wide control shown at the end of the title row. */
  titleAction?: ReactNode;
  children: ReactNode;
  onCategoryChange: (category: SettingsCategory) => void;
  /** Told the height the open page needs without scrolling (the island sizes itself to it). */
  onContentHeight?: (height: number) => void;
  search: SettingsSearchController;
  /** A picked result: the group or row to bring into view once its page is open. */
  target: SettingsSearchTarget | null;
}) {
  const categoryTitle = useCategoryTitle();
  const layoutRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useSettingsContentHeight(layoutRef, `${category}:${search.searching ? "search" : "page"}`, onContentHeight);

  // A stable card and row anchor distinguishes identical labels (for example nine quota switches).
  // A closed source is never silently enabled: reveal its header, then the row if the user enables it.
  useEffect(() => {
    const panel = panelRef.current;
    if (!target || !panel || search.searching || target.category !== category || target.kind === "page") return;
    let highlighted: HTMLElement | null = null;
    let animationTimer = 0;
    const highlight = (element: HTMLElement) => {
      if (highlighted === element) return;
      highlighted?.classList.remove("settings-row--found");
      highlighted = element;
      panel.scrollTop += element.getBoundingClientRect().top - panel.getBoundingClientRect().top
        - (panel.clientHeight - element.offsetHeight) / 2;
      element.classList.add("settings-row--found");
      window.clearTimeout(animationTimer);
      animationTimer = window.setTimeout(() => element.classList.remove("settings-row--found"), 1800);
    };
    const reveal = () => {
      const scope = target.anchor ? panel.querySelector<HTMLElement>(`[data-settings-anchor="${CSS.escape(target.anchor)}"]`) : panel;
      if (!scope) return false;
      const header = scope.querySelector<HTMLElement>(".agent-tool-card__header");
      let element: HTMLElement | null | undefined;
      if (target.rowAnchor) {
        const row = scope.querySelector<HTMLElement>(`[data-settings-row="${CSS.escape(target.rowAnchor)}"]`);
        element = row?.querySelector<HTMLElement>(".settings-row") ?? row;
      } else if (target.kind === "group" && target.anchor) {
        element = header ?? scope;
      } else {
        const selector = target.kind === "group" ? ".settings-group__title" : ".settings-row__title";
        const found = [...scope.querySelectorAll<HTMLElement>(selector)]
          .find((node) => node.textContent?.replace(/\s+/g, " ").trim() === target.title);
        element = found?.closest<HTMLElement>(target.kind === "group" ? ".settings-group" : ".settings-row");
      }
      if (!element) {
        if (header) highlight(header);
        return false;
      }
      highlight(element);
      return true;
    };
    const observer = new MutationObserver(() => { if (reveal()) observer.disconnect(); });
    const frame = requestAnimationFrame(() => {
      if (!reveal()) observer.observe(panel, { childList: true, subtree: true });
    });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.clearTimeout(animationTimer);
      highlighted?.classList.remove("settings-row--found");
    };
  }, [target, category, search.searching]);

  return (
    <div className="settings-layout" ref={layoutRef}>
      <SettingsSidebar
        category={category}
        onCategoryChange={onCategoryChange}
        searchField={<SettingsSearchField search={search} />}
      />

      {/* Keyed by page so each page opens scrolled to the top. */}
      <div className="editor-panel" data-select-viewport key={search.searching ? "search" : category} ref={panelRef}>
        {search.searching ? (
          <SettingsSearchResults search={search} />
        ) : (
          <>
            <div className="settings-page__header">
              <h1 className="settings-page__title">{categoryTitle(category)}</h1>
              {titleAction}
            </div>
            {children}
          </>
        )}
      </div>
    </div>
  );
}
