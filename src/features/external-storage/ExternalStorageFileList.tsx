import type { PointerEvent as ReactPointerEvent, RefObject } from "react";
import { Check, File as FileIcon, Folder, X } from "lucide-react";
import { useLocale, useTranslation } from "../../i18n";
import {
  formatExternalSize, formatExternalStamp, iconKeyFor, type ExternalEntry, type ExternalView,
} from "./types";

const ICON = { strokeWidth: 1.5, absoluteStrokeWidth: true } as const;

type Props = {
  entries: ExternalEntry[];
  view: ExternalView;
  /** Shell icons by cache key; a missing entry falls back to a lucide glyph. */
  icons: Record<string, string>;
  selected: string[];
  busy: boolean;
  maxHeight: number;
  renaming: string | null;
  renameValue: string;
  renameInputRef: RefObject<HTMLInputElement | null>;
  listRef: RefObject<HTMLDivElement | null>;
  onSelect: (path: string, additive: boolean, range: boolean) => void;
  onPress: (event: ReactPointerEvent, entry: ExternalEntry) => void;
  onMove: (event: ReactPointerEvent) => void;
  onRelease: () => void;
  onActivate: (entry: ExternalEntry) => void;
  onRenameChange: (value: string) => void;
  onRenameSubmit: () => void;
  onRenameCancel: () => void;
};

/** The file area in either view: a list with dates and sizes, or a 5-wide icon grid. */
export function ExternalStorageFileList(props: Props) {
  const t = useTranslation().externalStorage;
  const { locale } = useLocale();
  const { entries, view, icons, selected, busy, renaming } = props;

  const glyph = (entry: ExternalEntry, size: number) => {
    const source = icons[iconKeyFor(entry)];
    if (source) {
      return <img className="ext-storage-icon-img" src={source} alt="" draggable={false}
        width={size} height={size} />;
    }
    return entry.isDir ? <Folder size={size} {...ICON} /> : <FileIcon size={size} {...ICON} />;
  };

  const renameField = (
    <span className="ext-storage-rename">
      <input ref={props.renameInputRef} value={props.renameValue} aria-label={t.renamePrompt}
        onChange={(event) => props.onRenameChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            props.onRenameSubmit();
          }
          if (event.key === "Escape") {
            // Stop here: otherwise the island's Escape handler sees the same key
            // and collapses the window out from under the editor.
            event.stopPropagation();
            event.preventDefault();
            props.onRenameCancel();
          }
        }} />
      {view === "list" && (
        <>
          <button type="button" className="ext-storage-icon-button" aria-label={t.yes}
            onClick={props.onRenameSubmit}><Check size={12} {...ICON} /></button>
          <button type="button" className="ext-storage-icon-button" aria-label={t.no}
            onClick={props.onRenameCancel}><X size={12} {...ICON} /></button>
        </>
      )}
    </span>
  );

  return (
    <div className={`ext-storage-list ext-storage-list--${view}`} role="list" ref={props.listRef}
      style={{ maxHeight: `${props.maxHeight}px` }}>
      {entries.length === 0 && !busy && <p className="ext-storage-empty">{t.empty}</p>}

      {view === "icons"
        ? entries.map((entry) => (
          <div key={entry.path} role="listitem"
            className={`ext-storage-tile${selected.includes(entry.path) ? " ext-storage-tile--selected" : ""}`}>
            <button type="button" className="ext-storage-tile__main"
              onPointerDown={(event) => props.onPress(event, entry)}
              onPointerMove={props.onMove}
              onPointerUp={props.onRelease}
              onClick={(event) => props.onSelect(entry.path, event.ctrlKey || event.metaKey, event.shiftKey)}
              onDoubleClick={() => props.onActivate(entry)}>
              <span className="ext-storage-tile__icon">{glyph(entry, 32)}</span>
              <span className="ext-storage-tile__name">{entry.name}</span>
            </button>
            {renaming === entry.path && renameField}
          </div>
        ))
        : entries.map((entry) => (
          <div key={entry.path} role="listitem"
            className={`ext-storage-row${selected.includes(entry.path) ? " ext-storage-row--selected" : ""}`}>
            <button type="button" className="ext-storage-row__main"
              onPointerDown={(event) => props.onPress(event, entry)}
              onPointerMove={props.onMove}
              onPointerUp={props.onRelease}
              onClick={(event) => props.onSelect(entry.path, event.ctrlKey || event.metaKey, event.shiftKey)}
              onDoubleClick={() => props.onActivate(entry)}>
              <span className="ext-storage-row__icon">{glyph(entry, 16)}</span>
              <span className="ext-storage-row__name">{entry.name}</span>
              {/* The size cell stays put for folders, so every date ends flush right. */}
              <span className="ext-storage-row__size">
                {entry.isDir ? "" : formatExternalSize(entry.size, locale)}
              </span>
              <span className="ext-storage-row__date">
                {entry.modified ? formatExternalStamp(entry.modified, locale) : ""}
              </span>
            </button>
            {renaming === entry.path && renameField}
          </div>
        ))}
    </div>
  );
}
