import { useEffect, useRef } from "react";
import { useTranslation } from "../../i18n";
import type { SettingsSearchEntry } from "./settingsSearch";
import type { SettingsSearchController } from "./useSettingsSearch";
import "./SettingsSearch.css";

/** What a result opens: the page for a page, or "page · card" for a setting inside one. */
function resultMeta(search: SettingsSearchController, entry: SettingsSearchEntry) {
  const page = search.titleFor(entry.category);
  return entry.kind === "page" ? page : [page, entry.group].filter(Boolean).join(" · ");
}

/** The panel shown while a query is active: matches with their page and card as context. */
export function SettingsSearchResults({ search }: { search: SettingsSearchController }) {
  const text = useTranslation().settings.search;
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(".settings-search__item--active")
      ?.scrollIntoView({ block: "nearest" });
  }, [search.activeIndex, search.results]);

  return (
    <>
      <div className="settings-page__header">
        <h1 className="settings-page__title">{text.title}</h1>
        <span className="settings-search__count" role="status" aria-live="polite">
          {search.loading ? "" : text.resultCount(search.results.length)}
        </span>
      </div>
      {/* One stable child so the island remeasures when the loading line becomes the result list. */}
      <div className="settings-search__body">
        {search.loading ? (
          <p className="settings-search__empty">{text.loading}</p>
        ) : search.results.length === 0 ? (
          <p className="settings-search__empty">{text.noResults}</p>
        ) : (
          <div className="settings-search__list" id="settings-search-results" ref={listRef} role="listbox" aria-label={text.title}>
            {search.results.map((entry, index) => (
              <button
                key={entry.id}
                id={`settings-search-option-${index}`}
                type="button"
                role="option"
                aria-selected={index === search.activeIndex}
                aria-label={[entry.title, resultMeta(search, entry)].filter(Boolean).join(" ")}
                className={`settings-search__item${index === search.activeIndex ? " settings-search__item--active" : ""}`}
                onMouseEnter={() => search.setActiveIndex(index)}
                onClick={() => search.open(entry)}
              >
                <span className="settings-search__item-title">{entry.title}</span>
                <span className="settings-search__item-meta">{resultMeta(search, entry)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
