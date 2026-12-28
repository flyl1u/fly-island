import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { File as FileIcon, Folder, FolderOpen, Search, X } from "lucide-react";
import { useTranslation } from "../../i18n";
import { useExternalStorage } from "../external-storage/useExternalStorage.ts";
import { useLocalDisk } from "../local-disk/useLocalDisk.ts";
import type { DiskTab } from "../local-disk/storage.ts";
import { openEverythingPath, revealEverythingPath, searchEverything, type EverythingHit } from "./api.ts";
import { filterByDrives } from "./searchFilter.ts";
import "./DiskSearch.css";

const ICON = { strokeWidth: 1.5, absoluteStrokeWidth: true } as const;
const DEBOUNCE_MS = 250;
const MAX_RESULTS = 50;

/**
 * Search box in the tab row. Everything indexes the whole machine, so hits are
 * narrowed to the volumes of the sub-feature currently on screen: local disks
 * on the local tab, removable volumes on the external storage tab.
 */
export function DiskSearch({ tab }: { tab: DiskTab }) {
  const t = useTranslation().diskManagement.search;
  const local = useLocalDisk();
  const external = useExternalStorage();
  const rootRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef(0);
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [hits, setHits] = useState<EverythingHit[]>([]);
  const [total, setTotal] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);

  const letters = useMemo(
    () => (tab === "local" ? local.drives : external.devices)
      .map((drive) => drive.letter.trim().charAt(0).toUpperCase())
      .filter(Boolean),
    [tab, local.drives, external.devices],
  );
  const scoped = useMemo(() => filterByDrives(hits, letters), [hits, letters]);

  useEffect(() => {
    const query = text.trim();
    const token = ++requestRef.current;
    if (!open || !query || letters.length === 0) {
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
  }, [text, open, letters]);

  // Close the result list when the click lands outside the search box.
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  const clear = () => { setText(""); setOpen(false); setError(""); };
  const openHit = (hit: EverythingHit) => { void openEverythingPath(hit.path).catch(() => {}); };
  const reveal = (hit: EverythingHit) => { void revealEverythingPath(hit.path).catch(() => {}); };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      // Keep the island's own Escape handler from collapsing the window.
      event.preventDefault();
      event.stopPropagation();
      clear();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const hit = scoped.find((item) => item.path === picked) ?? scoped[0];
      if (hit) openHit(hit);
    }
  };

  const status = letters.length === 0
    ? t.noDrives
    : busy
      ? t.searching
      : error
        ? (error.includes("Everything") ? t.notRunning : t.failed)
        : scoped.length === 0
          ? t.noResults
          : t.results(scoped.length, total);

  return (
    <div className="disk-mgmt-search" ref={rootRef}>
      <span className="disk-mgmt-search__field">
        <Search size={12} {...ICON} />
        <input type="text" value={text} placeholder={t.placeholder} aria-label={t.placeholder}
          onChange={(event) => { setText(event.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)} onKeyDown={onKeyDown} />
        {text && (
          <button type="button" className="disk-mgmt-search__clear" title={t.clear} aria-label={t.clear}
            onClick={clear}><X size={11} {...ICON} /></button>
        )}
      </span>
      {open && text.trim() && (
        <div className="disk-mgmt-search__results" role="listbox" aria-label={t.placeholder}>
          <p className="disk-mgmt-search__status">{status}</p>
          {scoped.map((hit) => (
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
