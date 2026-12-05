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

  // The page mounts in the same commit, so the row is already in the panel when this runs. A
  // retry covers a plugin group that is still arriving.
  useEffect(() => {
    const panel = panelRef.current;
    if (!target || !panel || search.searching || target.category !== category) return;
    const selector = target.kind === "group" ? ".settings-group__title" : ".settings-row__title";
    const reveal = () => {
      const found = [...panel.querySelectorAll<HTMLElement>(selector)]
        .find((node) => node.textContent?.replace(/\s+/g, " ").trim() === target.title);
      const element = found?.closest<HTMLElement>(target.kind === "group" ? ".settings-group" : ".settings-row");
      if (!element) return false;
      panel.scrollTop += element.getBoundingClientRect().top - panel.getBoundingClientRect().top
        - (panel.clientHeight - element.offsetHeight) / 2;
      element.classList.add("settings-row--found");
      window.setTimeout(() => element.classList.remove("settings-row--found"), 1800);
      return true;
    };
    let retry = 0;
    const frame = requestAnimationFrame(() => {
      if (!reveal()) retry = window.setTimeout(reveal, 150);
    });
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(retry);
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
