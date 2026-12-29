/** Shared store for the local disk page and settings: one state, all subscribers. */
import {
  copyLocalEntries, deleteLocalEntries, listLocalDrives, listLocalEntries, openLocalDrive,
  openLocalEntry, pasteLocalEntries, planLocalPaste, readLocalClipboard, renameLocalEntry,
  revealLocalEntry, startLocalDrag,
} from "./api.ts";
import { LOCAL_STORAGE_KEYS, loadPreferences, savePreferences } from "./storage.ts";
import { entryIds, sameEntries, answerConflicts, sortEntries, type PasteConflictQueue } from "../external-storage/state.ts";
import type { ConflictAction, PasteResult } from "../external-storage/types.ts";
import type {
  ExternalClipboard, ExternalEntry, ExternalNotice, ExternalSortKey,
  LocalDrive, LocalPreferences, LocalSnapshot, PasteChoices, PastePlan,
} from "./types.ts";

const NOTICE_MS = 1800;

export type LocalDiskState = {
  drives: LocalDrive[];
  browsingId: string | null;
  /** Path relative to the volume root, with `/` separators. */
  path: string;
  entries: ExternalEntry[];
  listTruncated: boolean;
  busy: boolean;
  error: string | null;
  notice: ExternalNotice | null;
  clipboard: ExternalClipboard;
  recovery: PasteResult[] | null;
  pasting: boolean;
  pasteConflict: PasteConflictQueue | null;
  preferences: LocalPreferences;
};

let state: LocalDiskState = {
  drives: [],
  browsingId: null,
  path: "",
  entries: [],
  listTruncated: false,
  busy: false,
  error: null,
  notice: null,
  clipboard: { count: 0, cut: false },
  pasting: false, recovery: null,
  pasteConflict: null,
  preferences: loadPreferences(),
};
const listeners = new Set<() => void>();
let loadToken = 0;
let noticeTimer: ReturnType<typeof setTimeout> | null = null;
let noticeToken = 0;
let pasteToken = 0;
let changing = false;
let pasteSuffix = "_copy";

function update(next: LocalDiskState): void {
  if (next === state) return;
  state = next;
  listeners.forEach((listener) => listener());
}

function fail(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function notify(kind: ExternalNotice["kind"], count = 1, skipped = 0, partial = 0): void {
  if (noticeTimer) clearTimeout(noticeTimer);
  noticeToken += 1;
  update({ ...state, error: null, notice: { token: noticeToken, kind, count, skipped, partial } });
  noticeTimer = setTimeout(() => {
    noticeTimer = null;
    update({ ...state, notice: null });
  }, NOTICE_MS);
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getLocalDiskState(): LocalDiskState {
  return state;
}

export function getLocalDiskServerState(): LocalDiskState {
  return state;
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === null || LOCAL_STORAGE_KEYS.includes(event.key)) {
      const preferences = loadPreferences();
      if (JSON.stringify(preferences) !== JSON.stringify(state.preferences)) {
        update({ ...state, preferences });
      }
    }
  });
}

/** Re-reads the drives without touching the current folder. Used on window focus. */
export async function refreshDrives(): Promise<void> {
  try {
    const snapshot: LocalSnapshot = await listLocalDrives();
    const present = new Set(snapshot.drives.map((drive) => drive.id));
    const browsingId = state.browsingId && present.has(state.browsingId) ? state.browsingId : null;
    if (browsingId !== state.browsingId) loadToken += 1;
    update({
      ...state,
      drives: snapshot.drives,
      browsingId,
      busy: browsingId === state.browsingId && state.busy,
      path: browsingId === state.browsingId ? state.path : "",
      entries: browsingId === state.browsingId ? state.entries : [],
      pasteConflict: browsingId === state.browsingId ? state.pasteConflict : null,
    });
  } catch {
    // Web preview without a host: keep the last good list.
  }
}

export async function refreshClipboard(): Promise<void> {
  try {
    const clipboard = await readLocalClipboard();
    if (clipboard.count === state.clipboard.count && clipboard.cut === state.clipboard.cut) return;
    update({ ...state, clipboard });
  } catch {
    // Keep the last known clipboard.
  }
}

export async function loadDirectory(path: string): Promise<void> {
  const id = state.browsingId;
  if (!id) return;
  const token = ++loadToken;
  update({ ...state, busy: true, error: null, path, pasteConflict: path === state.path ? state.pasteConflict : null });
  try {
    const listing = await listLocalEntries(id, path);
    if (token !== loadToken) return;
    update({ ...state, entries: listing.entries, listTruncated: listing.truncated, busy: false });
  } catch (error) {
    if (token !== loadToken) return;
    if (state.path) {
      await loadDirectory("");
      return;
    }
    update({ ...state, busy: false, error: fail(error) });
  }
}

export function browseDrive(id: string): void {
  update({ ...state, browsingId: id, path: "", entries: [], listTruncated: false, error: null, pasteConflict: null });
  void loadDirectory("");
}

export function goHome(): void {
  loadToken += 1;
  update({ ...state, browsingId: null, path: "", entries: [], listTruncated: false, busy: false, error: null, pasteConflict: null });
}

export function goUp(): void {
  if (!state.path) {
    goHome();
    return;
  }
  const index = state.path.lastIndexOf("/");
  void loadDirectory(index < 0 ? "" : state.path.slice(0, index));
}

export function enterFolder(entry: ExternalEntry): void {
  if (entry.isDir) void loadDirectory(entry.path);
}

export async function copySelection(paths: string[], cut: boolean): Promise<void> {
  const id = state.browsingId;
  if (!id || paths.length === 0) return;
  try {
    await copyLocalEntries(id, paths, cut, entryIds(state.entries, paths));
    notify(cut ? "cut" : "copy", paths.length);
    void refreshClipboard();
  } catch (error) {
    update({ ...state, error: fail(error) });
  }
}

export async function pasteIntoCurrent(copySuffix: string): Promise<void> {
  const id = state.browsingId;
  if (!id || state.busy || changing || state.pasting || state.recovery || state.pasteConflict) return;
  if (!state.path) {
    update({ ...state, error: "DISK_LOCAL_ROOT", notice: null });
    return;
  }
  const token = loadToken;
  const path = state.path;
  pasteSuffix = copySuffix;
  update({ ...state, busy: true, error: null });
  try {
    const plan: PastePlan = await planLocalPaste(id, path, copySuffix);
    if (token !== loadToken || id !== state.browsingId) return;
    if (plan.conflicts.length > 0) {
      pasteToken += 1;
      update({
        ...state,
        busy: false,
        pasteConflict: {
          token: pasteToken, planId: plan.planId, cut: plan.cut, items: plan.items,
          entries: plan.conflicts, index: 0, choices: {},
        },
      });
      return;
    }
    await runPaste(id, path, {}, copySuffix, plan.planId);
  } catch (error) {
    if (token !== loadToken || id !== state.browsingId) return;
    update({ ...state, busy: false, error: fail(error) });
  }
}

export async function answerPasteConflict(action: ConflictAction, applyAll: boolean): Promise<void> {
  const queue = state.pasteConflict;
  if (!queue || queue.index >= queue.entries.length) return;
  const answered = answerConflicts(queue, action, applyAll);
  if (answered === queue) return;
  const next = { ...state, pasteConflict: answered };
  update(next);
  const done = next.pasteConflict;
  const id = next.browsingId;
  if (!id || !done || done.index < done.entries.length) return;
  await runPaste(id, next.path, done.choices, pasteSuffix, done.planId);
}

export function cancelPaste(): void {
  if (state.pasteConflict) update({ ...state, pasteConflict: null, busy: false });
}

async function runPaste(
  id: string, path: string, choices: PasteChoices, copySuffix: string, planId: string,
): Promise<void> {
  if (state.pasting || state.recovery) return;
  const token = loadToken;
  update({ ...state, pasting: true, pasteConflict: null, busy: true, error: null });
  try {
    const outcome = await pasteLocalEntries(id, path, choices, copySuffix, planId);
    const review = outcome.partial > 0 || outcome.results?.some((row) => row.backup || row.staging || row.error);
    if (review || token !== loadToken) update({ ...state, recovery: outcome.results });
    if (id === state.browsingId && path === state.path) await loadDirectory(path);
    await refreshClipboard();
    if (!review && !state.recovery) notify("paste", outcome.copied + outcome.moved, outcome.skipped);
  } catch (error) {
    update({ ...state, busy: token !== loadToken && state.busy, recovery: [
      { source: "", target: path, status: "check", backup: null, staging: null, error: fail(error) },
    ] });
  } finally {
    update({ ...state, pasting: false });
  }
}

export function dismissRecovery(): void {
  update({ ...state, recovery: null });
}

export async function deleteSelection(paths: string[], permanent: boolean, snapshot: ExternalEntry[]) {
  return changeEntry(paths, snapshot, permanent ? "purge" : "delete",
    (id, ids) => deleteLocalEntries(id, paths, permanent, ids));
}

export async function renameSelection(path: string, newName: string, snapshot: ExternalEntry[]) {
  return changeEntry([path], snapshot, "rename", (id, ids) => renameLocalEntry(id, path, newName, ids[0]));
}

async function changeEntry(
  paths: string[], snapshot: ExternalEntry[], kind: "delete" | "purge" | "rename",
  run: (id: string, identities: string[]) => Promise<void>,
): Promise<boolean> {
  const id = state.browsingId;
  if (!id || changing || state.busy || state.pasting || !sameEntries(snapshot, state.entries, paths)) return false;
  changing = true;
  const token = loadToken;
  try {
    await run(id, entryIds(snapshot, paths));
    if (token === loadToken && id === state.browsingId) {
      notify(kind, paths.length);
      await loadDirectory(state.path);
    }
    return true;
  } catch (error) {
    update({ ...state, error: fail(error), notice: null });
    return false;
  } finally {
    changing = false;
  }
}

export function openSelection(path: string, identity: string | null): void {
  const id = state.browsingId;
  if (!id || entryIds(state.entries, [path])[0] !== (identity ?? "")) return;
  void openLocalEntry(id, path, identity ?? "").catch((error: unknown) => update({ ...state, error: fail(error) }));
}

export function revealSelection(path: string): void {
  const id = state.browsingId;
  if (!id) return;
  void revealLocalEntry(id, path, entryIds(state.entries, [path])[0]).catch((error: unknown) => update({ ...state, error: fail(error) }));
}

/** Opens the directory currently on screen in Explorer. */
export function openCurrentFolderInExplorer(): void {
  const id = state.browsingId;
  if (!id) return;
  void openLocalEntry(id, state.path).catch((error: unknown) => update({ ...state, error: fail(error) }));
}

export function dragSelection(paths: string[]): void {
  const id = state.browsingId;
  if (!id || paths.length === 0) return;
  void startLocalDrag(id, paths, entryIds(state.entries, paths)).catch((error: unknown) => update({ ...state, error: fail(error) }));
}

export function showDriveInExplorer(drive: LocalDrive): void {
  void openLocalDrive(drive.letter, drive.id).catch((error: unknown) => update({ ...state, error: fail(error) }));
}

export function setPreferences(patch: Partial<LocalPreferences>): void {
  const next = { ...state.preferences, ...patch };
  update({ ...state, preferences: next });
  savePreferences(next);
}

export function sortedEntries(): ExternalEntry[] {
  return sortEntries(state.entries, state.preferences.sortKey as ExternalSortKey, state.preferences.sortAsc);
}
