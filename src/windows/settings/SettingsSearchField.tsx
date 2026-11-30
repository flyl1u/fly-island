import { useEffect, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Search, X } from "lucide-react";
import { useTranslation } from "../../i18n";
import type { SettingsSearchController } from "./useSettingsSearch";
import "./SettingsSearch.css";

/**
 * The settings search field, at the top of the sidebar. Ctrl+F jumps here from anywhere in the
 * settings; Esc clears the query, or leaves the field when it is already empty.
 */
export function SettingsSearchField({ search }: { search: SettingsSearchController }) {
  const text = useTranslation().settings.search;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "f") return;
      event.preventDefault();
      search.inputRef.current?.focus();
      search.inputRef.current?.select();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [search.inputRef]);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (search.query) search.clear();
      else event.currentTarget.blur();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      search.move(event.key === "ArrowDown" ? 1 : -1);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      search.openActive();
    }
  };

  const activeId = search.searching && search.results.length > 0
    ? `settings-search-option-${search.activeIndex}`
    : undefined;

  return (
    <div className="settings-search-field">
      <Search className="settings-search-field__icon" size={14} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
      <input
        ref={search.inputRef}
        className="settings-search-field__input"
        type="text"
        role="combobox"
        value={search.query}
        placeholder={text.placeholder}
        aria-label={text.label}
        aria-controls={search.searching ? "settings-search-results" : undefined}
        aria-activedescendant={activeId}
        aria-expanded={search.searching}
        aria-autocomplete="list"
        aria-haspopup="listbox"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        onChange={(event) => search.onChange(event.target.value)}
        onKeyDown={onKeyDown}
      />
      {search.query ? (
        <button
          type="button"
          className="settings-search-field__clear"
          aria-label={text.clear}
          onClick={() => {
            search.clear();
            search.inputRef.current?.focus();
          }}
        >
          <X size={12} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
