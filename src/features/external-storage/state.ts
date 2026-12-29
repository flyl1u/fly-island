/** Pure state transitions for the External Storage island page. No browser or IPC calls. */
import type {
  ConflictAction, ExternalClipboard, ExternalDevice, ExternalEntry, ExternalNotice,
  ExternalPreferences, ExternalSortKey, PasteChoices, PasteConflict, PastePlan, PasteResult,
} from "./types.ts";

/** The queue of name clashes the island is asking about, one at a time. */
export type PasteConflictQueue = {
  planId: string;
  /** Bumped per paste so the dialog can restart its own transient state. */
  token: number;
  cut: boolean;
  /** How many items the paste covers in total, for the "3 of 8" line. */
  items: number;
  entries: PasteConflict[];
  /** Entry being asked about; `entries.length` means every clash is answered. */
  index: number;
  choices: PasteChoices;
};

export type ExternalState = {
  devices: ExternalDevice[];
  /** Devices waiting for the Yes / No / Later question. */
  pendingIds: string[];
  /** Device id -> wall-clock ms when asking again. */
  snoozedUntil: Record<string, number>;
  /** Device ids silenced until they are unplugged. */
  ignoredIds: string[];
  browsingId: string | null;
  /** Whether the "remind me later" delay picker is expanded (shared with the height calculation). */
  snoozeOpen: boolean;
  /** Path relative to the volume root. */
  path: string;
  entries: ExternalEntry[];
  /** The folder has more items than the host returns; show a hint instead of implying it is complete. */
  listTruncated: boolean;
  error: string | null;
  /** Transient "copied / cut / renamed" confirmation; cleared by the store's timer. */
  notice: ExternalNotice | null;
  /** Clipboard file list, mirrored so the Paste button knows when it can act. */
  clipboard: ExternalClipboard;
  /** Set while a paste is waiting for a name-clash answer. */
  recovery: PasteResult[] | null;
  pasting: boolean;
  pasteConflict: PasteConflictQueue | null;
  busy: boolean;
  connected: boolean;
  preferences: ExternalPreferences;
};

export function initialState(preferences: ExternalPreferences, ignoredIds: readonly string[]): ExternalState {
  return {
    devices: [],
    pendingIds: [],
    snoozedUntil: {},
    ignoredIds: [...ignoredIds],
    browsingId: null,
    snoozeOpen: false,
    path: "",
    entries: [],
    listTruncated: false,
    error: null,
    notice: null,
    clipboard: { count: 0, cut: false },
    pasting: false, recovery: null,
    pasteConflict: null,
    busy: false,
    connected: false,
    preferences,
  };
}

/**
 * Diffs the host's device list against the previous one. Only newly seen, non-silent devices
 * become pending; removing a device clears its ignore and snooze, which is the "replug" boundary.
 */
export function transitionOnSnapshot(
  current: ExternalState,
  snapshot: { devices: ExternalDevice[] },
  now = Date.now(),
): ExternalState {
  const present = new Set(snapshot.devices.map((device) => device.id));
  const previous = new Set(current.devices.map((device) => device.id));
  // Earlier versions used an unqualified serial + label or just the drive letter.
  // A cloned pair cannot safely share an answer to an insertion prompt.
  const ignoredIds = current.ignoredIds.flatMap((id) => {
    if (present.has(id)) return [id];
    const matches = snapshot.devices.filter(({ serial, label, letter }) =>
      id === (serial && label ? `${serial.toString(16).padStart(8, "0")}-${label}` : `letter-${letter[0]}`));
    return matches.length === 1 ? [matches[0].id] : [];
  });
  const snoozedUntil: Record<string, number> = {};
  for (const [id, until] of Object.entries(current.snoozedUntil)) {
    if (present.has(id) && !ignoredIds.includes(id)) snoozedUntil[id] = until;
  }
  const pendingIds = current.pendingIds.filter((id) => present.has(id) && !(id in snoozedUntil));
  for (const device of snapshot.devices) {
    if (previous.has(device.id) || ignoredIds.includes(device.id) || device.id in snoozedUntil) continue;
    if (!pendingIds.includes(device.id)) pendingIds.push(device.id);
  }
  const browsingId = current.browsingId && present.has(current.browsingId) ? current.browsingId : null;
  const stillBrowsing = browsingId === current.browsingId;
  return {
    ...current,
    devices: snapshot.devices,
    pendingIds,
    snoozeOpen: pendingIds.join("\0") === current.pendingIds.join("\0") ? current.snoozeOpen : false,
    snoozedUntil: withExpiredPromoted(snoozedUntil, pendingIds, present, now),
    ignoredIds,
    browsingId,
    busy: stillBrowsing && current.busy,
    path: stillBrowsing ? current.path : "",
    entries: stillBrowsing ? current.entries : [],
    pasteConflict: stillBrowsing ? current.pasteConflict : null,
    connected: true,
  };
}

function withExpiredPromoted(
  snoozedUntil: Record<string, number>,
  pendingIds: string[],
  present: Set<string>,
  now: number,
): Record<string, number> {
  const remaining: Record<string, number> = {};
  for (const [id, until] of Object.entries(snoozedUntil)) {
    if (until <= now) {
      if (present.has(id) && !pendingIds.includes(id)) pendingIds.push(id);
    } else {
      remaining[id] = until;
    }
  }
  return remaining;
}

/** Called every second promotes elapsed snoozes back to the question. */
export function tick(current: ExternalState, now = Date.now()): ExternalState {
  let changed = false;
  const pendingIds = [...current.pendingIds];
  const snoozedUntil: Record<string, number> = {};
  const present = new Set(current.devices.map((device) => device.id));
  for (const [id, until] of Object.entries(current.snoozedUntil)) {
    if (until <= now) {
      changed = true;
      if (present.has(id) && !current.ignoredIds.includes(id) && !pendingIds.includes(id)) pendingIds.push(id);
    } else {
      snoozedUntil[id] = until;
    }
  }
  return changed ? { ...current, pendingIds, snoozedUntil } : current;
}

export function answerNo(current: ExternalState, id: string): ExternalState {
  return {
    ...current,
    snoozeOpen: false,
    pendingIds: current.pendingIds.filter((item) => item !== id),
    snoozedUntil: omit(current.snoozedUntil, id),
    ignoredIds: current.ignoredIds.includes(id) ? current.ignoredIds : [...current.ignoredIds, id],
    browsingId: current.browsingId === id ? null : current.browsingId,
    entries: current.browsingId === id ? [] : current.entries,
  };
}

export function answerLater(current: ExternalState, id: string, minutes: number, now = Date.now()): ExternalState {
  return {
    ...current,
    snoozeOpen: false,
    pendingIds: current.pendingIds.filter((item) => item !== id),
    snoozedUntil: { ...current.snoozedUntil, [id]: now + Math.max(1, minutes) * 60_000 },
  };
}

export function answerYes(current: ExternalState, id: string): ExternalState {
  return {
    ...current,
    snoozeOpen: false,
    pendingIds: current.pendingIds.filter((item) => item !== id),
    snoozedUntil: omit(current.snoozedUntil, id),
    browsingId: id,
    path: "",
    entries: [],
    listTruncated: false,
    error: null,
    notice: null,
    pasteConflict: null,
  };
}

/** Starts the clash dialog for a paste whose plan found duplicate names. */
export function beginPasteConflict(current: ExternalState, plan: PastePlan, token: number): ExternalState {
  if (plan.conflicts.length === 0) return current;
  return {
    ...current,
    busy: false,
    pasteConflict: {
      token, planId: plan.planId, cut: plan.cut, items: plan.items, entries: plan.conflicts, index: 0, choices: {},
    },
  };
}

/**
 * Records one answer and moves on. `applyAll` copies it onto every remaining clash,
 * which is the only way to get through a folder of same-named files quickly.
 */
export function resolvePasteConflict(
  current: ExternalState,
  action: ConflictAction,
  applyAll: boolean,
): ExternalState {
  const queue = current.pasteConflict;
  if (!queue) return current;
  const next = answerConflicts(queue, action, applyAll);
  return next === queue ? current : { ...current, pasteConflict: next };
}

/** "Replace all" stops before the first item which needs a safer decision. */
export function answerConflicts(queue: PasteConflictQueue, action: ConflictAction, applyAll: boolean) {
  const choices: PasteChoices = { ...queue.choices };
  let index = queue.index;
  while (index < queue.entries.length) {
    const entry = queue.entries[index];
    if (action === "replace" && !entry.canReplace) break;
    choices[entry.source] = action;
    index += 1;
    if (!applyAll) break;
  }
  return index === queue.index ? queue : { ...queue, choices, index };
}

export function cancelPasteConflict(current: ExternalState): ExternalState {
  return current.pasteConflict ? { ...current, pasteConflict: null, busy: false } : current;
}

/** How many clashes are still unanswered; 0 means the paste can run. */
export function pendingConflicts(queue: PasteConflictQueue | null): number {
  if (!queue) return 0;
  return Math.max(0, queue.entries.length - queue.index);
}

export function omit(record: Record<string, number>, id: string): Record<string, number> {
  if (!(id in record)) return record;
  const next = { ...record };
  delete next[id];
  return next;
}

export function deviceById(state: ExternalState, id: string | null): ExternalDevice | null {
  if (!id) return null;
  return state.devices.find((device) => device.id === id) ?? null;
}export function hasPending(state: ExternalState): boolean {
  return state.pendingIds.length > 0;
}

/**
 * Orders entries for the file list: folders first, then by the chosen key.
 * The direction only reorders within those two groups, so a descending sort
 * never buries every folder under the files.
 */
export function sortEntries(
  entries: readonly ExternalEntry[],
  key: ExternalSortKey,
  ascending: boolean,
): ExternalEntry[] {
  const direction = ascending ? 1 : -1;
  const byName = (left: ExternalEntry, right: ExternalEntry) =>
    left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: "base" });
  const compare = (left: ExternalEntry, right: ExternalEntry): number => {
    if (key === "size") return (left.size - right.size) * direction || byName(left, right);
    if (key === "modified") return (left.modified - right.modified) * direction || byName(left, right);
    return byName(left, right) * direction;
  };
  return [...entries].sort((left, right) =>
    (left.isDir === right.isDir ? compare(left, right) : left.isDir ? -1 : 1));
}

/** Capture the same rows the user selected, even across a folder refresh. */
export function entryIds(entries: readonly ExternalEntry[], paths: readonly string[]): string[] {
  const ids = new Map(entries.map((entry) => [entry.path, entry.identity]));
  return paths.map((path) => ids.get(path) ?? "");
}

export function sameEntries(before: readonly ExternalEntry[], after: readonly ExternalEntry[], paths: readonly string[]) {
  const ids = entryIds(after, paths);
  return paths.length > 0 && entryIds(before, paths).every((id, index) => id && id === ids[index]);
}
