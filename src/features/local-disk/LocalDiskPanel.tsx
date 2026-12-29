import {
  useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent,
} from "react";
import { Check, Copy, Folder, FolderOpen, HardDrive, Pencil, Scissors, Trash2 } from "lucide-react";
import { useTranslation } from "../../i18n";
import { DeleteConfirmDialog, type DeleteMode } from "../external-storage/DeleteConfirmDialog.tsx";
import { ExternalConfirmDialog } from "../external-storage/ExternalConfirm.tsx";
import { ExternalStorageFileList } from "../external-storage/ExternalStorageFileList.tsx";
import { sameEntries, pendingConflicts, sortEntries } from "../external-storage/state.ts";
import { diskErrorText, isRiskyFile, type ExternalEntry } from "../external-storage/types.ts";
import { panelBackgroundHandlers } from "../external-storage/panelBackground.ts";
import { useFileIcons } from "../external-storage/useFileIcons.ts";
import {
  copySelection, deleteSelection, dragSelection, enterFolder, goUp, openSelection,
  pasteIntoCurrent, renameSelection, revealSelection,
} from "./store.ts";
import { LocalDiskConflict } from "./LocalDiskConflict.tsx";
import { LocalDiskDriveMenu } from "./LocalDiskDriveMenu.tsx";
import { LocalDiskHome } from "./LocalDiskHome.tsx";
import { LocalDiskToolbar } from "./LocalDiskToolbar.tsx";
import { useLocalDisk } from "./useLocalDisk.ts";
import "../external-storage/ExternalStorageIslandPanel.css";
import "../external-storage/ExternalStorageOverlays.css";
import "./LocalDiskPanel.css";

const DRAG_THRESHOLD_PX = 4;
const ICON = { strokeWidth: 1.5, absoluteStrokeWidth: true } as const;

function stemLength(name: string): number {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? dot : name.length;
}

/** Local disk landing page and file browser, sharing the external storage file controls. */
export function LocalDiskPanel() {
  const t = useTranslation().externalStorage;
  const d = useTranslation().diskManagement.local;
  const state = useLocalDisk();
  const errorText = diskErrorText(state.error, t);
  const [selected, setSelected] = useState<string[]>([]);
  const anchorRef = useRef<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const renameInputRef = useRef<HTMLInputElement>(null);
  const renameSelectRef = useRef(0);
  const renameEntries = useRef<ExternalEntry[]>([]);
  const previousEntries = useRef(state.entries);
  const pressRef = useRef<{ x: number; y: number; path: string } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [driveMenu, setDriveMenu] = useState(false);
  const [deleting, setDeleting] = useState<{ mode: DeleteMode; paths: string[]; snapshot: ExternalEntry[] } | null>(null);
  const [opening, setOpening] = useState<ExternalEntry | null>(null);

  const browsing = state.drives.find((drive) => drive.id === state.browsingId) ?? null;
  const entries = useMemo(
    () => sortEntries(state.entries, state.preferences.sortKey, state.preferences.sortAsc),
    [state.entries, state.preferences.sortKey, state.preferences.sortAsc],
  );
  const icons = useFileIcons(entries);

  useEffect(() => {
    setSelected([]);
    setRenaming(null);
    setDriveMenu(false);
    setDeleting(null);
    setOpening(null);
    anchorRef.current = null;
  }, [state.browsingId, state.path]);
  useLayoutEffect(() => {
    const before = previousEntries.current;
    previousEntries.current = state.entries;
    if (before === state.entries) return;
    setSelected((current) => !current.length || sameEntries(before, state.entries, current) ? current : []);
    setDeleting((current) => current && sameEntries(current.snapshot, state.entries, current.paths) ? current : null);
    setOpening((current) => current && sameEntries(before, state.entries, [current.path]) ? current : null);
    setRenaming((path) => path && sameEntries(before, state.entries, [path]) ? path : null);
  }, [state.entries]);
  useEffect(() => {
    if (!renaming) return;
    const node = renameInputRef.current;
    if (!node) return;
    node.focus();
    node.setSelectionRange(0, renameSelectRef.current);
  }, [renaming]);

  // Same Explorer-style background navigation as the external storage page:
  // one click drops the selection, a double click on empty space goes up one
  // level and at the volume root returns to the local disk landing page.
  const background = panelBackgroundHandlers(goUp, () => setSelected([]));

  const startRename = (path: string, entry?: ExternalEntry) => {
    const name = entry?.name ?? "";
    renameEntries.current = state.entries;
    setRenaming(path);
    setRenameValue(name);
    renameSelectRef.current = entry?.isDir ? name.length : stemLength(name);
  };

  const select = (path: string, additive: boolean, range: boolean) => {
    const paths = entries.map((entry) => entry.path);
    if (range) {
      const start = paths.indexOf(anchorRef.current ?? path);
      const end = paths.indexOf(path);
      if (start >= 0 && end >= 0) {
        const picked = paths.slice(Math.min(start, end), Math.max(start, end) + 1);
        setSelected((current) => (additive ? [...new Set([...current, ...picked])] : picked));
        return;
      }
    }
    if (additive) {
      setSelected((current) => (current.includes(path) ? current.filter((item) => item !== path) : [...current, path]));
      anchorRef.current = path;
    } else {
      setSelected([path]);
      anchorRef.current = path;
    }
  };

  useEffect(() => {
    if (!browsing || renaming || opening || deleting || state.pasteConflict || state.busy) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (document.querySelector(".disk-mgmt [aria-modal=true]")) return;
      if (event.target instanceof Element && event.target.closest("input, textarea, [contenteditable], [role=dialog], [role=listbox], .disk-mgmt-search")) return;
      if (event.ctrlKey || event.metaKey) {
        const key = event.key.toLowerCase();
        if (key === "c" || key === "x") {
          if (selected.length === 0) return;
          event.preventDefault();
          void copySelection(selected, key === "x");
          return;
        }
        if (key === "a") {
          if (entries.length === 0) return;
          event.preventDefault();
          setSelected(entries.map((entry) => entry.path));
          anchorRef.current = entries[0]?.path ?? null;
          return;
        }
        if (key === "v") {
          event.preventDefault();
          void pasteIntoCurrent(t.copySuffix);
        }
        return;
      }
      if (event.key === "F2" && selected.length === 1) {
        event.preventDefault();
        const path = selected[0];
        startRename(path, entries.find((item) => item.path === path));
        return;
      }
      if (event.key === "Delete" && selected.length > 0 && !deleting) {
        event.preventDefault();
        setDeleting({ mode: event.shiftKey ? "forever" : "trash", paths: [...selected], snapshot: state.entries });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [browsing, renaming, selected, entries, deleting, opening, state.entries, state.pasteConflict, state.busy, t.copySuffix]);

  const press = (event: ReactPointerEvent, entry: ExternalEntry) => {
    pressRef.current = event.button === 0 ? { x: event.clientX, y: event.clientY, path: entry.path } : null;
  };
  const move = (event: ReactPointerEvent) => {
    const start = pressRef.current;
    if (!start) return;
    if ((event.buttons & 1) === 0) { pressRef.current = null; return; }
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < DRAG_THRESHOLD_PX) return;
    pressRef.current = null;
    dragSelection(selected.includes(start.path) ? selected : [start.path]);
  };

  const submitRename = async () => {
    const path = renaming;
    if (!path) return;
    const name = renameValue.trim();
    setRenaming(null);
    if (name) await renameSelection(path, name, renameEntries.current);
  };

  const confirmDelete = async () => {
    const request = deleting;
    if (!request) return;
    setSelected([]);
    setDeleting(null);
    if (request.mode === "trash") {
      if (sameEntries(request.snapshot, state.entries, request.paths)) revealSelection(request.paths[0]);
      return;
    }
    await deleteSelection(request.paths, true, request.snapshot);
  };

  const activate = (entry: ExternalEntry) => {
    if (entry.isDir) { enterFolder(entry); return; }
    if (isRiskyFile(entry.name)) setOpening(entry);
    else openSelection(entry.path, entry.identity);
  };

  const requestDelete = (mode: DeleteMode = "trash") => {
    if (selected.length === 0) return;
    setDeleting({ mode, paths: [...selected], snapshot: state.entries });
  };

  const notice = state.notice;
  const noticeText = notice
    ? (() => {
        if (notice.kind === "paste" && notice.count === 0) {
          return notice.skipped > 0 ? t.pasteSkipped : t.pasteEmpty;
        }
        const base = {
          copy: t.copied, cut: t.cutDone, paste: t.pasted, rename: t.renamed,
          delete: t.deleted, purge: t.purged, eject: t.ejected,
        }[notice.kind];
        const text = notice.count > 1 ? `${base} · ${notice.count}` : base;
        return notice.partial > 0 ? `${text} · ${t.pastePartial} ${notice.partial}` : text;
      })()
    : "";
  const toast = notice ? (
    <div key={notice.token} className="ext-storage-toast" role="status" aria-live="polite">
      <span className="ext-storage-toast__icon"><Check size={11} {...ICON} /></span>
      <span className="ext-storage-toast__text">{noticeText}</span>
    </div>
  ) : null;

  if (!browsing) {
    return <><LocalDiskHome />{state.error && <p role="alert" className="ext-storage-error">{errorText}</p>}{toast}</>;
  }

  const conflict = pendingConflicts(state.pasteConflict) > 0 ? state.pasteConflict : null;

  return (
    <section className="ext-storage-panel ext-storage-panel--files" aria-label={t.title} {...background}>
      <header className="ext-storage-panel__head" title={t.upHint}>
        <span className="ext-storage-device-switch" onDoubleClick={(event) => event.stopPropagation()}>
          <button type="button" className="ext-storage-icon-button" title={d.switchDrive}
            aria-label={d.switchDrive} aria-haspopup="menu" aria-expanded={driveMenu}
            onClick={() => setDriveMenu(!driveMenu)}>
            <HardDrive size={14} {...ICON} />
          </button>
          {driveMenu && <LocalDiskDriveMenu onClose={() => setDriveMenu(false)} />}
        </span>
        <strong>{browsing.letter}</strong>
        <span className="ext-storage-path">{state.path ? `/${state.path}` : t.root}</span>
      </header>
      <LocalDiskToolbar selectedCount={selected.length} />
      <ExternalStorageFileList
        entries={entries}
        view={state.preferences.view}
        icons={icons}
        selected={selected}
        busy={state.busy}
        maxHeight={state.preferences.view === "icons"
          ? Math.ceil(state.preferences.maxRows / 5) * 76 + 8
          : state.preferences.maxRows * 34 + 12}
        renaming={renaming}
        renameValue={renameValue}
        renameInputRef={renameInputRef}
        listRef={listRef}
        onSelect={select}
        onPress={press}
        onMove={move}
        onRelease={() => { pressRef.current = null; }}
        onActivate={activate}
        onRenameChange={setRenameValue}
        onRenameSubmit={() => void submitRename()}
        onRenameCancel={() => setRenaming(null)}
      />
      {state.listTruncated && <p className="ext-storage-truncated">{t.listTruncated}</p>}
      <div className="ext-storage-actions ext-storage-actions--file">
        <button type="button" className="ext-storage-button" disabled={selected.length === 0}
          onClick={() => void copySelection(selected, false)}><Copy size={12} {...ICON} />{t.copy}</button>
        <button type="button" className="ext-storage-button" disabled={selected.length === 0}
          onClick={() => void copySelection(selected, true)}><Scissors size={12} {...ICON} />{t.cut}</button>
        <button type="button" className="ext-storage-button" disabled={selected.length !== 1}
          onClick={() => startRename(selected[0], entries.find((item) => item.path === selected[0]))}>
          <Pencil size={12} {...ICON} />{t.rename}
        </button>
        <button type="button" className="ext-storage-button" disabled={selected.length !== 1}
          title={t.open} aria-label={t.open} onClick={() => {
            const entry = entries.find((item) => item.path === selected[0]);
            if (entry) activate(entry);
          }}><FolderOpen size={12} {...ICON} /></button>
        <button type="button" className="ext-storage-button" disabled={selected.length !== 1}
          title={t.reveal} aria-label={t.reveal} onClick={() => revealSelection(selected[0])}>
          <Folder size={12} {...ICON} />
        </button>
        <button type="button" className="ext-storage-button ext-storage-button--danger" disabled={selected.length === 0}
          title={`${t.delete} · ${t.deleteShiftHint}`} onClick={() => requestDelete()}>
          <Trash2 size={12} {...ICON} />{t.delete}
        </button>
      </div>
      {state.error && <p className="ext-storage-error">{errorText}</p>}
      {conflict && <LocalDiskConflict queue={conflict} />}
      {deleting && (
        <DeleteConfirmDialog
          names={deleting.paths.map((path) => entries.find((entry) => entry.path === path)?.name ?? path)}
          mode={deleting.mode}
          canPurge={deleting.paths.length === 1 && deleting.snapshot.some((item) =>
            item.path === deleting.paths[0] && !!item.identity && !item.isDir)}
          note={errorText}
          onMode={(mode) => setDeleting({ ...deleting, mode })}
          onConfirm={() => void confirmDelete()}
          onCancel={() => setDeleting(null)}
        />
      )}
      {opening && (
        <ExternalConfirmDialog
          title={t.openRiskTitle}
          hint={t.openRiskHint(opening.name)}
          action={t.openRiskAction}
          cancel={t.cancel}
          danger
          onCancel={() => setOpening(null)}
          onConfirm={() => {
            const path = opening.path;
            setOpening(null);
            openSelection(path, opening.identity);
          }}
        />
      )}
      {toast}
    </section>
  );
}
