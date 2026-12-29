/** Shared store: the island page, the alert page and settings all read the same state. */
import {
  copyExternalEntries, deleteExternalEntries, ejectExternalDevice, listExternalDevices, listExternalEntries,
  openExternalEntry, pasteExternalEntries, planExternalPaste, readExternalClipboard, renameExternalEntry,
  revealExternalEntry, startExternalStorageDrag, stopExternalStorageMonitor,
} from "./api";
import {
  STORAGE_KEYS, loadIgnored, loadPreferences, saveIgnored, savePreferences,
} from "./storage";
import {
  entryIds, sameEntries, answerLater, answerNo, answerYes, beginPasteConflict, cancelPasteConflict, initialState, resolvePasteConflict,
  tick, transitionOnSnapshot, type ExternalState,
} from "./state";
import type {
  ConflictAction, ExternalEntry, ExternalNotice, ExternalPreferences, ExternalSnapshot, PasteChoices,
} from "./types";

const NOTICE_MS = 1800;
let state = initialState(loadPreferences(), loadIgnored());
const listeners = new Set<() => void>();
let loadToken = 0;
let noticeTimer: ReturnType<typeof setTimeout> | null = null;
let noticeToken = 0;
let pasteToken = 0;
let changing = false;
let ejecting = false;
/** Suffix chosen by the last paste, reused when the clash dialog finally runs it. */
let pasteSuffix = "_copy";

function update(next: ExternalState) {
  if (next === state) return;
  state = next;
  listeners.forEach((listener) => listener());
}

/** Shows a short "copied / cut / renamed" confirmation, then clears it again. */
function notify(kind: ExternalNotice["kind"], count = 1, skipped = 0, partial = 0): void {
  if (noticeTimer) clearTimeout(noticeTimer);
  noticeToken += 1;
  update({ ...state, error: null, notice: { token: noticeToken, kind, count, skipped, partial } });
  noticeTimer = setTimeout(() => {
    noticeTimer = null;
    update({ ...state, notice: null });
  }, NOTICE_MS);
}

function fail(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/**
 * Re-reads the keys this feature owns. `storage` fires in *other* documents only,
 * which is exactly what is wanted: the settings window and the island show the
 * same preferences, and neither loops on its own write.
 */
function reloadShared(): void {
  const preferenceText = JSON.stringify(state.preferences);
  const ignored = loadIgnored();
  const preferences = loadPreferences();
  if (ignored.join("\u0000") === state.ignoredIds.join("\u0000")
    && JSON.stringify(preferences) === preferenceText) return;
  update({ ...state, ignoredIds: ignored, preferences });
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === null || STORAGE_KEYS.includes(event.key)) reloadShared();
  });
}

export function getExternalStorageState(): ExternalState {
  return state;
}

export function getExternalStorageServerState(): ExternalState {
  return state;
}

/** Refreshes the device list without starting the native listener (used on window focus). */
export async function refreshDevices(): Promise<void> {
  try {
    applySnapshot(await listExternalDevices());
  } catch {
    // The host may not be available in a web preview; keep the last good list.
  }
}

export function applySnapshot(snapshot: ExternalSnapshot): void {
  const next = transitionOnSnapshot(state, snapshot);
  if (next.browsingId !== state.browsingId) loadToken += 1;
  const previousIgnored = state.ignoredIds;
  update(next);
  if (next.ignoredIds !== previousIgnored) saveIgnored(next.ignoredIds);
}

export function tickNow(): void {
  update(tick(state));
}

/** Re-reads the clipboard's file list so the Paste button reflects Explorer's state. */
export async function refreshClipboard(): Promise<void> {
  try {
    const clipboard = await readExternalClipboard();
    if (clipboard.count === state.clipboard.count && clipboard.cut === state.clipboard.cut) return;
    update({ ...state, clipboard });
  } catch {
    // The host may be absent in a web preview; keep the last known clipboard.
  }
}

let browseRefreshAt = 0;

/**
 * Reloads the current folder after the user has been away in Explorer. Throttled
 * because it is also called on every pointer-enter of the island.
 */
export function refreshBrowsing(): void {
  if (!state.browsingId) return;
  const now = Date.now();
  if (now - browseRefreshAt < 700) return;
  browseRefreshAt = now;
  void loadDirectory(state.path);
}

export function markDisconnected(): void {
  if (state.connected) {
    loadToken += 1;
    update({ ...state, connected: false });
  }
}

export function markConnected(): void {
  if (!state.connected) update({ ...state, connected: true });
}

export async function resetMonitor(): Promise<void> {
  loadToken += 1;
  const wasConnected = state.connected;
  if (!wasConnected) return;
  markDisconnected();
  try { await stopExternalStorageMonitor(); } catch { /* host may be absent */ }
}

export async function loadDirectory(path: string): Promise<void> {
  const id = state.browsingId;
  if (!id) return;
  const token = ++loadToken;
  update({ ...state, busy: true, error: null, path, pasteConflict: path === state.path ? state.pasteConflict : null });
  try {
    const listing = await listExternalEntries(id, path);
    if (token !== loadToken) return;
    update({ ...state, entries: listing.entries, listTruncated: listing.truncated, busy: false });
  } catch (error) {
    if (token !== loadToken) return;
    if (state.path) {
      // The folder went away (deleted in Explorer, or another volume was
      // plugged into the same letter): fall back to the root instead of
      // leaving the user staring at "path is not available".
      await loadDirectory("");
      return;
    }
    update({ ...state, busy: false, error: fail(error) });
  }
}

export function acceptDevice(id: string): void {
  update(answerYes(state, id));
  void loadDirectory("");
}

export function ignoreDevice(id: string): void {
  update(answerNo(state, id));
  saveIgnored(state.ignoredIds);
}

export function setSnoozeOpen(open: boolean): void {
  if (state.snoozeOpen === open) return;
  update({ ...state, snoozeOpen: open });
}

export function snoozeDevice(id: string, minutes: number): void {
  update(answerLater(state, id, minutes));
}

export function browseDevice(id: string): void {
  update(answerYes(state, id));
  void loadDirectory("");
}

/** Opens a volume's root in Explorer from the landing page's action row. */
export function openDeviceInExplorer(id: string): void {
  void openExternalEntry(id, "").catch((error: unknown) => update({ ...state, error: fail(error) }));
}

export function enterFolder(entry: ExternalEntry): void {
  if (!entry.isDir) return;
  void loadDirectory(entry.path);
}

/** Back to the device list, which is where the root of a volume leads. */
export function goHome(): void {
  loadToken += 1;
  update({ ...state, browsingId: null, path: "", entries: [], busy: false, pasteConflict: null });
}

export function goUp(): void {
  if (!state.path) {
    // At the root the parent is the list of connected volumes, but only when a
    // second one exists: with a single device there is nothing to switch to.
    if (state.devices.length > 1) goHome();
    return;
  }
  const index = state.path.lastIndexOf("/");
  void loadDirectory(index < 0 ? "" : state.path.slice(0, index));
}

export async function copySelection(paths: string[], cut: boolean): Promise<void> {
  const id = state.browsingId;
  if (!id || paths.length === 0) return;
  try {
    await copyExternalEntries(id, paths, cut, entryIds(state.entries, paths));
    notify(cut ? "cut" : "copy", paths.length);
    void refreshClipboard();
  } catch (error) {
    update({ ...state, error: fail(error) });
  }
}

/**
 * Pastes the clipboard into the folder on screen. Duplicate names are asked about
 * first; the actual copy only starts once every clash has an answer.
 */
export async function pasteIntoCurrent(copySuffix: string): Promise<void> {
  const id = state.browsingId;
  if (!id || !state.path || state.busy || changing || state.pasting || state.recovery || state.pasteConflict) return;
  const token = loadToken;
  const path = state.path;
  pasteSuffix = copySuffix;
  update({ ...state, busy: true, error: null });
  try {
    const plan = await planExternalPaste(id, path, copySuffix);
    if (token !== loadToken || id !== state.browsingId) return;
    if (plan.conflicts.length > 0) {
      pasteToken += 1;
      update(beginPasteConflict(state, plan, pasteToken));
      return;
    }
    await runPaste(id, path, {}, copySuffix, plan.planId);
  } catch (error) {
    if (token !== loadToken || id !== state.browsingId) return;
    update({ ...state, busy: false, error: fail(error) });
  }
}

/** Answers one clash; the last answer kicks off the real paste. */
export async function answerPasteConflict(action: ConflictAction, applyAll: boolean): Promise<void> {
  const next = resolvePasteConflict(state, action, applyAll);
  if (next === state) return;
  update(next);
  const queue = next.pasteConflict;
  const id = next.browsingId;
  if (!id || !queue || queue.index < queue.entries.length) return;
  await runPaste(id, next.path, queue.choices, pasteSuffix, queue.planId);
}

export function cancelPaste(): void {
  update(cancelPasteConflict(state));
}

async function runPaste(
  id: string,
  path: string,
  choices: PasteChoices,
  copySuffix: string,
  planId: string,
): Promise<void> {
  if (state.pasting || state.recovery) return;
  const token = loadToken;
  update({ ...state, pasting: true, pasteConflict: null, busy: true, error: null });
  try {
    const outcome = await pasteExternalEntries(id, path, choices, copySuffix, planId);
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

export async function ejectDevice(id: string): Promise<void> {
  if (ejecting || state.pasting || !state.devices.some((device) => device.id === id)) return;
  ejecting = true;
  try {
    await ejectExternalDevice(id);
    await refreshDevices();
    notify("eject");
  } catch (error) {
    update({ ...state, error: fail(error), notice: null });
  } finally {
    ejecting = false;
  }
}

export async function deleteSelection(paths: string[], permanent: boolean, snapshot: ExternalEntry[]) {
  return changeEntry(paths, snapshot, permanent ? "purge" : "delete",
    (id, ids) => deleteExternalEntries(id, paths, permanent, ids));
}

export async function renameSelection(path: string, newName: string, snapshot: ExternalEntry[]) {
  return changeEntry([path], snapshot, "rename", (id, ids) => renameExternalEntry(id, path, newName, ids[0]));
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
  void openExternalEntry(id, path, identity ?? "").catch((error: unknown) => update({ ...state, error: fail(error) }));
}

export function revealSelection(path: string): void {
  const id = state.browsingId;
  if (!id) return;
  void revealExternalEntry(id, path, entryIds(state.entries, [path])[0]).catch((error: unknown) => update({ ...state, error: fail(error) }));
}

/** Opens the directory currently on screen in Explorer. */
export function openCurrentFolderInExplorer(): void {
  const id = state.browsingId;
  if (!id) return;
  void openExternalEntry(id, state.path).catch((error: unknown) => update({ ...state, error: fail(error) }));
}

export function dragSelection(paths: string[]): void {
  const id = state.browsingId;
  if (!id || paths.length === 0) return;
  void startExternalStorageDrag(id, paths, entryIds(state.entries, paths)).catch((error: unknown) => update({ ...state, error: fail(error) }));
}

export function setPreferences(patch: Partial<ExternalPreferences>): void {
  const next = { ...state.preferences, ...patch };
  update({ ...state, preferences: next });
  savePreferences(next);
}

export function clearIgnored(): void {
  update({ ...state, ignoredIds: [] });
  saveIgnored([]);
}
