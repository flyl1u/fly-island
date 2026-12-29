import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { File as FileIcon, Folder, FolderOpen, Search, X } from "lucide-react";
import { useTranslation } from "../../i18n";
import { isRiskyFile } from "../external-storage";
import { openEverythingPath, revealEverythingPath, searchEverything, type EverythingHit } from "./api.ts";
import { formatModified, formatSize, sortByModifiedDesc } from "./searchFormat.ts";
import "./DiskSearch.css";

const ICON = { strokeWidth: 1.5, absoluteStrokeWidth: true } as const;
const DEBOUNCE_MS = 250;
const MAX_RESULTS = 50;

/**
 * Everything searches the whole machine, so the box is deliberately independent
 * of the local/external tab. Results are newest-modified first and float across
 * the full panel width, giving long file names room to display completely.
 */
export function DiskSearch({ onConfirmOpen }: { onConfirmOpen: (hit: EverythingHit) => void }) {
  const { diskManagement, localeTag } = useTranslation();
  const t = diskManagement.search;
  const rootRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef(0);
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [hits, setHits] = useState<EverythingHit[]>([]);
  const [total, setTotal] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);

  const ordered = useMemo(() => sortByModifiedDesc(hits), [hits]);

  useEffect(() => {
    const query = text.trim();
    const token = ++requestRef.current;
    if (!open || !query) {
      setBusy(false);
      setHits([]);
      setTotal(0);
      setError("");
      return;
    }
    setBusy(true);
    const timer = setTimeout(() => {
      void searchEverything(query, MAX_RESULTS).then((snapshot) => {
        if (token !== requestRef.current) return;
        setHits(snapshot.results);
        setTotal(snapshot.total);
        setError("");
        setBusy(false);
        setPicked(null);
      }, (reason: unknown) => {
        if (token !== requestRef.current) return;
        setHits([]);
        setTotal(0);
        setError(String(reason));
        setBusy(false);
      });
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, open]);

  // Close the result list when the click lands outside the search box.
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  const clear = () => { setText(""); setOpen(false); setError(""); setHits([]); setTotal(0); };
  const openHit = (hit: EverythingHit) => {
    if (!open || busy) return;
    if (isRiskyFile(hit.path)) {
      setOpen(false);
      onConfirmOpen(hit);
      return;
    }
    void openEverythingPath(hit.path).catch(() => {});
  };
  const reveal = (hit: EverythingHit) => { void revealEverythingPath(hit.path).catch(() => {}); };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // The file browser also handles Ctrl+V, Ctrl+X and Delete on window.
    event.stopPropagation();
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      // Keep the island's own Escape handler from collapsing the window.
      event.preventDefault();
      clear();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const hit = ordered.find((item) => item.path === picked) ?? ordered[0];
      if (hit) openHit(hit);
    }
  };

  const status = busy
    ? t.searching
    : error
      ? (error.includes("Everything") ? t.notRunning : t.failed)
      : ordered.length === 0
        ? t.noResults
        : t.results(ordered.length, total);

  return (
    <div className="disk-mgmt-search" ref={rootRef}>
      <span className="disk-mgmt-search__field">
        <Search size={12} {...ICON} />
        <input type="text" value={text} placeholder={t.placeholder} aria-label={t.placeholder}
          onChange={(event) => {
            requestRef.current += 1;
            setHits([]);
            setPicked(null);
            setText(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)} onKeyDown={onKeyDown} />
        {text && (
          <button type="button" className="disk-mgmt-search__clear" title={t.clear} aria-label={t.clear}
            onClick={clear}><X size={11} {...ICON} /></button>
        )}
      </span>
      {open && text.trim() && (
        <div className="disk-mgmt-search__results" role="listbox" aria-label={t.title}>
          <div className="disk-mgmt-search__head">
            <strong>{t.title}</strong>
            <span className="disk-mgmt-search__hint">{t.sortHint}</span>
            <span className={`disk-mgmt-search__status${error ? " disk-mgmt-search__status--error" : ""}`}>{status}</span>
            <button type="button" className="disk-mgmt-search__close" title={t.close} aria-label={t.close}
              onClick={clear}><X size={11} {...ICON} /></button>
          </div>
          <div className="disk-mgmt-search__columns" aria-hidden="true">
            <span className="disk-mgmt-search__columns-icon" />
            <span className="disk-mgmt-search__columns-name">{t.nameColumn}</span>
            <span className="disk-mgmt-search__meta disk-mgmt-search__modified">{t.modifiedColumn}</span>
            <span className="disk-mgmt-search__meta disk-mgmt-search__size">{t.sizeColumn}</span>
            <span className="disk-mgmt-search__columns-action" />
          </div>
          {ordered.map((hit) => (
            <div key={hit.path} role="option" aria-selected={hit.path === picked}
              className={`disk-mgmt-search__hit${hit.path === picked ? " disk-mgmt-search__hit--picked" : ""}`}
              onClick={() => setPicked(hit.path)} onDoubleClick={() => openHit(hit)}>
              <span className="disk-mgmt-search__icon">
                {hit.isDir ? <Folder size={14} {...ICON} /> : <FileIcon size={14} {...ICON} />}
              </span>
              <span className="disk-mgmt-search__body">
                <strong title={hit.name}>{hit.name}</strong>
                <span title={hit.path}>{hit.path}</span>
              </span>
              <time className="disk-mgmt-search__meta disk-mgmt-search__modified"
                dateTime={hit.modifiedMs > 0 ? new Date(hit.modifiedMs).toISOString() : undefined}>
                {formatModified(hit.modifiedMs, localeTag)}
              </time>
              <span className="disk-mgmt-search__meta disk-mgmt-search__size">
                {formatSize(hit.size, hit.isDir)}
              </span>
              <button type="button" className="disk-mgmt-search__reveal"
                title={t.reveal} aria-label={t.reveal}
                onClick={(event) => { event.stopPropagation(); reveal(hit); }}>
                <FolderOpen size={12} {...ICON} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
