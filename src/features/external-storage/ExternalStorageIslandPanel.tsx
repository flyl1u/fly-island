import {
  useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent as ReactPointerEvent,
} from "react";
import {
  Check, Copy, Folder, FolderOpen, Pencil, Scissors, Trash2,
} from "lucide-react";
import { useTranslation } from "../../i18n";
import {
  copySelection, deleteSelection, dragSelection, enterFolder, goUp,
  openSelection, pasteIntoCurrent, renameSelection, revealSelection,
  setSnoozeOpen,
} from "./store";
import { deviceById, hasPending, pendingConflicts, sortEntries } from "./state";
import { DeleteConfirmDialog, type DeleteMode } from "./DeleteConfirmDialog";
import { ExternalConfirmDialog } from "./ExternalConfirm";
import { DeviceKindIcon } from "./DeviceIcons";
import { ExternalStorageAsk } from "./ExternalStorageAsk";
import { ExternalStorageHome } from "./ExternalStorageHome";
import { ExternalStorageDeviceMenu } from "./ExternalStorageDeviceMenu";
import { ExternalStorageFileList } from "./ExternalStorageFileList";
import { ExternalStorageToolbar } from "./ExternalStorageToolbar";
import { PasteConflictDialog } from "./PasteConflictDialog";
import { useExternalStorage } from "./useExternalStorage";
import { useFileIcons } from "./useFileIcons";
import { isRiskyFile, type ExternalEntry } from "./types";
import "./ExternalStorageIslandPanel.css";
import "./ExternalStorageOverlays.css";

const DRAG_THRESHOLD_PX = 4;
const ICON = { strokeWidth: 1.5, absoluteStrokeWidth: true } as const;

/** Length of the name without its extension, so a rename cannot clobber ".pdf". */
function stemLength(name: string): number {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? dot : name.length;
}

export function ExternalStorageIslandPanel() {
  const t = useTranslation().externalStorage;
  const state = useExternalStorage();
  const [selected, setSelected] = useState<string[]>([]);
  const anchorRef = useRef<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const renameInputRef = useRef<HTMLInputElement>(null);
  /** How much of the name the rename field starts out selected. */
  const renameSelectRef = useRef(0);
  const pressRef = useRef<{ x: number; y: number; path: string } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [gutter, setGutter] = useState(0);
  const [deviceMenu, setDeviceMenu] = useState(false);
  const [deleting, setDeleting] = useState<{ mode: DeleteMode; paths: string[] } | null>(null);
  /** A program from the card, waiting for the "open anyway" answer. */
  const [opening, setOpening] = useState<ExternalEntry | null>(null);
  const [snoozeMinutes, setSnoozeMinutes] = useState(state.preferences.snoozeMinutes);
  /** True for clicks on the panel's own background, not on a row, button or menu. */
  const onBlank = (target: EventTarget | null) => {
    const node = target instanceof HTMLElement ? target : null;
    if (!node) return false;
    return node.closest(
      ".ext-storage-row, .ext-storage-tile, .ext-storage-toolbar, .ext-storage-actions, "
      + ".ext-storage-panel__head, .ext-storage-menu, .ext-storage-conflict, .ext-storage-toast, input, button",
    ) === null;
  };
  // A single click on the background drops the selection; a double click goes up,
  // the way Explorer's detail view behaves.
  const onBackgroundClick = (event: MouseEvent<HTMLElement>) => {
    if (onBlank(event.target)) setSelected([]);
  };
  const onBackgroundDoubleClick = (event: MouseEvent<HTMLElement>) => {
    if (!onBlank(event.target)) return;
    setSelected([]);
    goUp();
  };

  const entries = useMemo(
    () => sortEntries(state.entries, state.preferences.sortKey, state.preferences.sortAsc),
    [state.entries, state.preferences.sortKey, state.preferences.sortAsc],
  );
  const icons = useFileIcons(entries);

  // The list scrolls, so its content box shrinks by the scrollbar width while
  // the toolbar keeps the full width. Mirroring that width keeps the eject
  // button lined up with the right edge of the rows below it.
  useEffect(() => {
    const node = listRef.current;
    if (!node) {
      setGutter(0);
      return;
    }
    const sync = () => setGutter(node.offsetWidth - node.clientWidth);
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(node);
    return () => observer.disconnect();
  }, [state.browsingId]);

  const pending = deviceById(state, state.pendingIds[0] ?? null);
  const browsing = deviceById(state, state.browsingId);
  const asking = !browsing && hasPending(state) && pending !== null;

  useEffect(() => {
    setSelected([]);
    setRenaming(null);
    setDeviceMenu(false);
    setDeleting(null);
    anchorRef.current = null;
  }, [state.browsingId, state.path]);
  // A cut elsewhere (or a paste that replaced the folder) can remove entries
  // behind our back; drop the stale paths so the action bar stays accurate.
  useEffect(() => {
    setSelected((current) => {
      if (current.length === 0) return current;
      const alive = current.filter((path) => state.entries.some((entry) => entry.path === path));
      return alive.length === current.length ? current : alive;
    });
  }, [state.entries]);
  useEffect(() => { setSnoozeMinutes(state.preferences.snoozeMinutes); }, [state.preferences.snoozeMinutes]);

  // Select the name without its extension, the way Explorer's rename does, so
  // typing cannot clobber ".pdf". Folders have no extension to protect.
  useEffect(() => {
    if (!renaming) return;
    const node = renameInputRef.current;
    if (!node) return;
    node.focus();
    node.setSelectionRange(0, renameSelectRef.current);
  }, [renaming]);

  const startRename = (path: string, entry?: ExternalEntry) => {
    const name = entry?.name ?? "";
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

  const requestDelete = (mode: DeleteMode = "trash") => {
    if (selected.length === 0) return;
    setDeleting({ mode, paths: [...selected] });
  };

  // Explorer-style keys, active only while browsing the file list and not typing a name.
  useEffect(() => {
    if (!browsing || renaming) return;
    const onKeyDown = (event: KeyboardEvent) => {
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
        setDeleting({ mode: event.shiftKey ? "forever" : "trash", paths: [...selected] });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [browsing, renaming, selected, entries, deleting, t.copySuffix]);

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
    if (name) await renameSelection(path, name);
  };

  const confirmDelete = async () => {
    const request = deleting;
    if (!request) return;
    setSelected([]);
    const done = await deleteSelection(request.paths, request.mode === "forever");
    // Keep asking when nothing was deleted: the reason (usually "this drive has
    // no Recycle Bin") is shown inside the dialog, and the other mode is one click
    // away instead of a silent permanent delete.
    setDeleting(done ? null : request);
  };

  /** Folders open in place; programs on the card ask first; anything else opens. */
  const activate = (entry: ExternalEntry) => {
    if (entry.isDir) {
      enterFolder(entry);
      return;
    }
    if (isRiskyFile(entry.name)) setOpening(entry);
    else openSelection(entry.path);
  };

  // One-line confirmation after a file action; the store clears it again.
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
  const conflict = pendingConflicts(state.pasteConflict) > 0 ? state.pasteConflict : null;

  if (asking && pending) {
    return (
      <ExternalStorageAsk
        device={pending}
        waiting={state.pendingIds.length}
        toast={toast}
        snoozeOpen={state.snoozeOpen}
        snoozeMinutes={snoozeMinutes}
        setSnoozeOpen={setSnoozeOpen}
        setSnoozeMinutes={setSnoozeMinutes}
      />
    );
  }

  if (!browsing) {
    return (
      <>
        <ExternalStorageHome />
        {toast}
      </>
    );
  }

  return (
    <section className="ext-storage-panel ext-storage-panel--files" aria-label={t.title}
      onClick={onBackgroundClick} onDoubleClick={onBackgroundDoubleClick}>
      <header className="ext-storage-panel__head" title={t.upHint}>
        <span className="ext-storage-device-switch" onDoubleClick={(event) => event.stopPropagation()}>
          <button type="button" className="ext-storage-icon-button" title={t.switchDevice}
            aria-label={t.switchDevice} aria-haspopup="menu" aria-expanded={deviceMenu}
            onClick={() => setDeviceMenu(!deviceMenu)}>
            <DeviceKindIcon kind={browsing.kind} size={14} />
          </button>
          {deviceMenu && <ExternalStorageDeviceMenu onClose={() => setDeviceMenu(false)} />}
        </span>
        {/* Just the drive letter: the folder path follows it. */}
        <strong>{browsing.letter}</strong>
        <span className="ext-storage-path">{state.path ? `/${state.path}` : t.root}</span>
      </header>
      <ExternalStorageToolbar selectedCount={selected.length} padRight={gutter} />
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
          }}>
          <FolderOpen size={12} {...ICON} />
        </button>
        <button type="button" className="ext-storage-button" disabled={selected.length !== 1}
          title={t.reveal} aria-label={t.reveal} onClick={() => revealSelection(selected[0])}>
          <Folder size={12} {...ICON} />
        </button>
        <button type="button" className="ext-storage-button ext-storage-button--danger" disabled={selected.length === 0}
          title={`${t.delete} · ${t.deleteShiftHint}`} onClick={() => requestDelete("trash")}>
          <Trash2 size={12} {...ICON} />{t.delete}
        </button>
      </div>
      {state.error && <p className="ext-storage-error">{state.error}</p>}
      {conflict && <PasteConflictDialog queue={conflict} />}
      {deleting && (
        <DeleteConfirmDialog
          names={deleting.paths.map((path) => entries.find((entry) => entry.path === path)?.name ?? path)}
          mode={deleting.mode}
          note={state.error}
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
            openSelection(path);
          }}
        />
      )}
      {toast}
    </section>
  );
}
