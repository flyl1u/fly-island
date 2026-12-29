import test from "node:test";
import assert from "node:assert/strict";
import {
  answerLater, answerNo, answerYes, beginPasteConflict, cancelPasteConflict, initialState,
  pendingConflicts, resolvePasteConflict, sortEntries, tick, transitionOnSnapshot,
} from "../../src/features/external-storage/state.ts";
import {
  normalizeIgnored, normalizePreferences, PREFERENCES_KEY,
} from "../../src/features/external-storage/storage.ts";
import {
  deviceTitle, formatExternalSize, iconKeyFor,
} from "../../src/features/external-storage/types.ts";
import { getExternalStorageIslandHeight } from "../../src/features/external-storage/islandHeight.ts";
import { NATIVE_PLUGINS } from "../../src/features/plugins/native/catalog.ts";
import { placedPlugins, standalonePages } from "../../src/features/plugins/placement.ts";

const device = (id, letter = "E") => ({
  id, letter, root: `${letter}:\\`, label: id, serial: 1, totalBytes: 1000, freeBytes: 500,
});

test("sorting keeps folders on top and honours the direction", () => {
  const entries = [
    { path: "b.txt", name: "b.txt", isDir: false, size: 20, modified: 200 },
    { path: "z", name: "z", isDir: true, size: 0, modified: 900 },
    { path: "a.txt", name: "a.txt", isDir: false, size: 10, modified: 100 },
    { path: "img10.png", name: "img10.png", isDir: false, size: 30, modified: 300 },
    { path: "img2.png", name: "img2.png", isDir: false, size: 40, modified: 400 },
    { path: "a", name: "a", isDir: true, size: 0, modified: 50 },
  ];
  const names = (list) => list.map((entry) => entry.name);
  assert.deepEqual(names(sortEntries(entries, "name", true)), ["a", "z", "a.txt", "b.txt", "img2.png", "img10.png"]);
  assert.deepEqual(names(sortEntries(entries, "name", false)), ["z", "a", "img10.png", "img2.png", "b.txt", "a.txt"]);
  // Folders stay on top even when sorting by size or date, descending included.
  assert.deepEqual(names(sortEntries(entries, "size", false)), ["a", "z", "img2.png", "img10.png", "b.txt", "a.txt"]);
  assert.deepEqual(names(sortEntries(entries, "modified", true)), ["a", "z", "a.txt", "b.txt", "img10.png", "img2.png"]);
});

test("icon keys are folders, extensions or the generic file", () => {
  assert.equal(iconKeyFor({ name: "Photos", isDir: true }), "__folder__");
  assert.equal(iconKeyFor({ name: "Report.PDF", isDir: false }), "pdf");
  assert.equal(iconKeyFor({ name: "notes", isDir: false }), "__file__");
  assert.equal(iconKeyFor({ name: ".gitignore", isDir: false }), "__file__");
  assert.equal(iconKeyFor({ name: "archive.tar.gz", isDir: false }), "gz");
});

test("a volume title is its label, else its type, never a bare letter", () => {
  const kinds = { flash: "Flash drive", card: "Memory card", drive: "Hard disk" };
  assert.equal(deviceTitle({ label: "USB_DISK", kind: "flash", letter: "F:" }, kinds), "USB_DISK");
  assert.equal(deviceTitle({ label: "", kind: "flash", letter: "E:" }, kinds), "Flash drive");
  assert.equal(deviceTitle({ label: "", kind: "card", letter: "G:" }, kinds), "Memory card");
});

test("a newly seen device is pending and an ignored one is not", () => {
  const base = initialState({ snoozeMinutes: 5, autoOpen: true, maxRows: 8 }, ["old"]);
  const first = transitionOnSnapshot(base, { devices: [device("a"), device("old", "F")] }, 1000);
  assert.deepEqual(first.pendingIds, ["a"]);
  assert.deepEqual(first.ignoredIds, ["old"]);
  const second = transitionOnSnapshot(first, { devices: [device("a"), device("b", "G")] }, 2000);
  assert.deepEqual(second.pendingIds, ["a", "b"]);
});

test("ignoring a device survives repeat snapshots until it is unplugged", () => {
  const seen = transitionOnSnapshot(initialState({ snoozeMinutes: 5, autoOpen: true, maxRows: 8 }, []), { devices: [device("a")] }, 1000);
  const ignored = answerNo(seen, "a");
  assert.deepEqual(ignored.pendingIds, []);
  assert.deepEqual(ignored.ignoredIds, ["a"]);
  const stillThere = transitionOnSnapshot(ignored, { devices: [device("a")] }, 2000);
  assert.deepEqual(stillThere.pendingIds, []);
  const unplugged = transitionOnSnapshot(stillThere, { devices: [] }, 3000);
  assert.deepEqual(unplugged.ignoredIds, []);
  const replugged = transitionOnSnapshot(unplugged, { devices: [device("a")] }, 4000);
  assert.deepEqual(replugged.pendingIds, ["a"]);
});

test("snooze promotes back to pending only after its deadline", () => {
  const seen = transitionOnSnapshot(initialState({ snoozeMinutes: 5, autoOpen: true, maxRows: 8 }, []), { devices: [device("a")] }, 0);
  const opened = { ...seen, snoozeOpen: true };
  const unplugged = transitionOnSnapshot(opened, { devices: [] }, 1);
  assert.equal(unplugged.snoozeOpen, false);

  const snoozed = answerLater(seen, "a", 5, 0);
  assert.equal(snoozed.snoozeOpen, false);
  assert.deepEqual(snoozed.pendingIds, []);
  assert.equal(snoozed.snoozedUntil.a, 300000);
  assert.deepEqual(tick(snoozed, 299999).pendingIds, []);
  assert.deepEqual(tick(snoozed, 300000).pendingIds, ["a"]);
  assert.deepEqual(tick(tick(snoozed, 300000), 300001).pendingIds, ["a"]);
});

test("accepting a device opens its root; removing it closes the browser", () => {
  const seen = transitionOnSnapshot(initialState({ snoozeMinutes: 5, autoOpen: true, maxRows: 8 }, []), { devices: [device("a")] }, 0);
  const browsing = answerYes(seen, "a");
  assert.equal(browsing.browsingId, "a");
  assert.equal(browsing.path, "");
  const removed = transitionOnSnapshot(browsing, { devices: [] }, 1);
  assert.equal(removed.browsingId, null);
});

test("persisted values normalize without trusting their shape", () => {
  assert.deepEqual(normalizeIgnored(["a", "a", "", 3, "b"]), ["a", "b"]);
  assert.deepEqual(normalizeIgnored(null), []);
  assert.deepEqual(normalizePreferences({ snoozeMinutes: 6, autoOpen: "yes", maxRows: 999 }), {
    snoozeMinutes: 5, autoOpen: true, maxRows: 20, view: "list", sortKey: "name", sortAsc: true,
  });
  assert.deepEqual(normalizePreferences({ snoozeMinutes: 11, autoOpen: false, maxRows: 1 }), {
    snoozeMinutes: 10, autoOpen: false, maxRows: 3, view: "list", sortKey: "name", sortAsc: true,
  });
  // A stored view survives, an unknown one falls back to the list.
  assert.equal(normalizePreferences({ view: "icons" }).view, "icons");
  assert.equal(normalizePreferences({ view: "details" }).view, "list");
  // Sorting is remembered too, including its direction.
  assert.equal(normalizePreferences({ sortKey: "size" }).sortKey, "size");
  assert.equal(normalizePreferences({ sortKey: "type" }).sortKey, "name");
  assert.equal(normalizePreferences({ sortAsc: false }).sortAsc, false);
  assert.equal(PREFERENCES_KEY, "fly-island-external-storage-preferences");
});

test("sizes and island heights stay in the panel's range", () => {
  assert.equal(formatExternalSize(1024, "en"), "1 KB");
  assert.equal(formatExternalSize(0, "zh-CN"), "0 B");
  assert.ok(getExternalStorageIslandHeight(0, true) < 420);
  assert.ok(getExternalStorageIslandHeight(0, true, true) > getExternalStorageIslandHeight(0, true, false));
  assert.ok(getExternalStorageIslandHeight(20, false) > getExternalStorageIslandHeight(2, false));
  // The device landing page grows with the number of volumes, up to four cards.
  assert.ok(getExternalStorageIslandHeight(3, false, false, true)
    > getExternalStorageIslandHeight(1, false, false, true));
  assert.equal(
    getExternalStorageIslandHeight(9, false, false, true),
    getExternalStorageIslandHeight(4, false, false, true),
  );
});

test("the external storage landing page uses the same two-column card rows as local disks", () => {
  const home = (rows, fontScale = 1) => getExternalStorageIslandHeight(rows, false, false, true, "list", fontScale);
  // Two cards share a row, so the second volume does not grow the island.
  assert.equal(home(2), home(1));
  // The third volume starts a new 84px row; the fourth joins it.
  assert.equal(home(3) - home(2), 84);
  assert.equal(home(4), home(3));
  // Four-line cards grow with the island font scale, as on the local grid.
  assert.ok(home(4, 1.2) > home(4));
});

const conflict = (name) => ({
  source: `D:\\drop\\${name}`, name, isDir: false, size: 10, canReplace: true, targetSize: 20, copyName: `${name}_副本`,
});

test("the clash dialog walks every duplicate and can answer them all at once", () => {
  const browsing = answerYes(
    transitionOnSnapshot(initialState({ snoozeMinutes: 5, autoOpen: true, maxRows: 8 }, []), { devices: [device("a")] }, 0),
    "a",
  );
  const plan = { items: 4, cut: false, conflicts: [conflict("a.txt"), conflict("b.txt"), conflict("c.txt")] };
  const started = beginPasteConflict(browsing, plan, 7);
  assert.equal(pendingConflicts(started.pasteConflict), 3);
  assert.equal(started.pasteConflict.index, 0);
  assert.equal(started.busy, false);

  const one = resolvePasteConflict(started, "skip", false);
  assert.deepEqual(one.pasteConflict.choices, { "D:\\drop\\a.txt": "skip" });
  assert.equal(pendingConflicts(one.pasteConflict), 2);

  const rest = resolvePasteConflict(one, "replace", true);
  assert.deepEqual(rest.pasteConflict.choices, {
    "D:\\drop\\a.txt": "skip", "D:\\drop\\b.txt": "replace", "D:\\drop\\c.txt": "replace",
  });
  assert.equal(pendingConflicts(rest.pasteConflict), 0);
  // Answering a finished queue is a no-op rather than an overrun.
  assert.equal(resolvePasteConflict(rest, "copy", false), rest);

  assert.equal(cancelPasteConflict(rest).pasteConflict, null);
  assert.equal(beginPasteConflict(browsing, { items: 1, cut: false, conflicts: [] }, 8), browsing);
});

test("unplugging the device drops a half-answered clash dialog", () => {
  const seen = transitionOnSnapshot(initialState({ snoozeMinutes: 5, autoOpen: true, maxRows: 8 }, []), { devices: [device("a")] }, 0);
  const started = beginPasteConflict(answerYes(seen, "a"), { items: 1, cut: true, conflicts: [conflict("x")] }, 1);
  assert.ok(started.pasteConflict);
  assert.equal(transitionOnSnapshot(started, { devices: [] }, 2).pasteConflict, null);
});

test("the plugin is an unlisted-by-default island plugin with a standalone settings page", () => {
  const plugin = NATIVE_PLUGINS.find((entry) => entry.id === "externalStorage");
  assert.ok(plugin);
  assert.equal(plugin.kind, "island");
  assert.deepEqual(plugin.settings, { placement: "standalone" });
  const enabled = { "externalStorage": true };
  const placed = standalonePages(placedPlugins(enabled, {}));
  assert.ok(placed.some((entry) => entry.category === "plugin:externalStorage"));
  assert.deepEqual(standalonePages(placedPlugins({ "externalStorage": false }, {})), []);
});
