import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { diskErrorText } from "../../src/features/external-storage/types.ts";
import * as labels from "../../src/i18n/sections/externalStorage.ts";
import * as transitions from "../../src/features/external-storage/state.ts";

// Only the stores' state machines run. No browser, file plugin, clipboard or device APIs.
function browser(feature, execute, overrides = {}) {
  const local = feature === "local-disk";
  const code = stripTypeScriptTypes(readFileSync(
    new URL(`../../src/features/${feature}/store.ts`, import.meta.url), "utf8",
  )).replace(/^import [^;]+;/gm, "").replace(/^export /gm, "");
  const plan = Promise.withResolvers();
  const calls = [];
  const name = local ? "Local" : "External";
  const store = runInNewContext(code + `
    ({ browse: ${local ? "browseDrive" : "browseDevice"}, loadDirectory,
       pasteIntoCurrent, answerPasteConflict, deleteSelection, copySelection, renameSelection, openSelection, dismissRecovery: () => dismissRecovery(), current: () => state })
  `, {
    ...transitions, Error,
    loadIgnored: () => [],
    loadPreferences: () => ({}),
    setTimeout: () => 1, clearTimeout: () => {},
    [`list${name}Entries`]: async () => ({ entries: [], truncated: false }),
    [`plan${name}Paste`]: () => plan.promise,
    [`read${name}Clipboard`]: async () => ({ count: 0, cut: false }),
    [`paste${name}Entries`]: async (...args) => {
      calls.push(args);
      if (execute) return execute(...args);
      return { copied: 1, moved: 0, skipped: 0, partial: 0 };
    },
    ...overrides,
  });
  const finish = (conflicts = []) => plan.resolve({ items: 1, cut: false, planId: "checked", conflicts });
  return { store, calls, finish };
}

for (const feature of ["local-disk", "external-storage"]) {
  test(`${feature}: root paste preserves the external workflow and explains the local restriction`, async () => {
    const { store, calls, finish } = browser(feature);
    store.browse("first");
    await store.loadDirectory("");
    finish();
    await store.pasteIntoCurrent("_copy");
    if (feature === "local-disk") {
      assert.equal(calls.length, 0);
      assert.equal(store.current().error, "DISK_LOCAL_ROOT");
    } else {
      assert.equal(calls.length, 1);
      assert.equal(calls[0][1], "");
      assert.equal(calls[0][4], "checked");
    }
  });

  test(`${feature}: navigation invalidates a pending preflight even after returning`, async () => {
    const { store, calls, finish } = browser(feature);
    store.browse("first");
    await store.loadDirectory("notes");
    const operation = store.pasteIntoCurrent("_copy");
    store.browse("second");
    store.browse("first");
    await store.loadDirectory("notes");
    finish();
    await operation;
    assert.equal(calls.length, 0);
    assert.equal(store.current().busy, false);
  });

  test(`${feature}: moving to another folder cancels outstanding conflict answers`, async () => {
    const { store, calls, finish } = browser(feature);
    store.browse("first");
    await store.loadDirectory("notes");
    finish([{ source: "sample", canReplace: true }]);
    await store.pasteIntoCurrent("_copy");
    assert.ok(store.current().pasteConflict);
    await store.loadDirectory("other");
    await store.answerPasteConflict("replace", false);
    assert.equal(calls.length, 0);
    assert.equal(store.current().pasteConflict, null);
  });

  for (const clash of [false, true]) {
    test(`${feature}: unchanged plan reaches execution with clash=${clash}`, async () => {
      const { store, calls, finish } = browser(feature);
      store.browse("first");
      await store.loadDirectory("notes");
      finish(clash ? [{ source: "sample", canReplace: true }] : []);
      await store.pasteIntoCurrent("_copy");
      if (clash) await store.answerPasteConflict("replace", false);
      assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
        ["first", "notes", clash ? { sample: "replace" } : {}, "_copy", "checked"],
      ]);
    });
  }
}

for (const feature of ["local-disk", "external-storage"]) {
  test(`${feature}: a second paste cannot discard A when B was locked halfway through a cut`, async () => {
    const source = new Map([["A", "only A"], ["B", "held B"]]);
    const target = new Map(source);
    // Old cross-volume cleanup reached A, then failed to delete the open B.
    for (const name of source.keys()) {
      if (name === "B") break;
      source.delete(name);
    }
    assert.deepEqual([...source.keys()], ["B"]);
    const { store, calls, finish } = browser(feature, async (_id, _path, choices) => {
      if (choices.folder === "replace") {
        target.clear();
        for (const [name, value] of source) target.set(name, value);
      }
      return { moved: 0, skipped: 1, copied: 0, partial: 0 };
    });
    store.browse("mount");
    await store.loadDirectory("notes");
    finish([{ source: "folder", isDir: true, canReplace: false }]);
    await store.pasteIntoCurrent("_copy");
    await store.answerPasteConflict("replace", true);
    assert.equal(target.get("A"), "only A");
    assert.equal(calls.length, 0);
    await store.answerPasteConflict("skip", false);
    assert.equal(calls[0][2].folder, "skip");
  });

  test(`${feature}: apply-all stops at a directory or a file/folder clash`, async () => {
    const { store, calls, finish } = browser(feature);
    store.browse("mount");
    await store.loadDirectory("notes");
    finish([{ source: "file", canReplace: true }, { source: "other", canReplace: false }]);
    await store.pasteIntoCurrent("_copy");
    await store.answerPasteConflict("replace", true);
    assert.equal(calls.length, 0);
    assert.equal(store.current().pasteConflict.index, 1);
    await store.answerPasteConflict("copy", false);
    assert.deepEqual({ ...calls[0][2] }, { file: "replace", other: "copy" });
  });
}

for (const feature of ["local-disk", "external-storage"]) {
  test(feature + ": preserve each outcome and block replay across navigation until acknowledged", async () => {
    const job = Promise.withResolvers();
    const { store, calls, finish } = browser(feature, () => job.promise);
    store.browse("first");
    await store.loadDirectory("notes");
    finish();
    const running = store.pasteIntoCurrent("_copy");
    await new Promise((resolve) => setImmediate(resolve));
    await store.loadDirectory("other");
    const duplicate = store.pasteIntoCurrent("_copy");
    const results = [
      { source: "A", target: "notes/A", status: "copied", backup: "notes/.old" },
      { source: "B", target: "notes/B", status: "check", staging: "notes/.copy", error: "locked" },
      { source: "C", target: "notes/C", status: "pending" },
    ];
    job.resolve({ copied: 1, moved: 0, skipped: 1, partial: 1, results });
    await Promise.all([running, duplicate]);
    assert.equal(calls.length, 1);
    assert.equal(store.current().path, "other");
    await store.loadDirectory("yet-another");
    assert.deepEqual(store.current().recovery, results);
    await store.pasteIntoCurrent("_copy");
    assert.equal(calls.length, 1);
    store.dismissRecovery();
    assert.equal(store.current().recovery, null);
  });

  test(feature + ": transport failure after navigation cannot hide uncertain completion", async () => {
    const job = Promise.withResolvers();
    const { store, finish } = browser(feature, () => job.promise);
    store.browse("first");
    await store.loadDirectory("notes");
    finish();
    const running = store.pasteIntoCurrent("_copy");
    await new Promise((resolve) => setImmediate(resolve));
    store.browse("second");
    job.reject(new Error("connection lost"));
    await running;
    assert.equal(store.current().recovery[0].error, "connection lost");
    assert.equal(store.current().recovery[0].status, "check");
    assert.match(store.current().recovery[0].target, /notes/);
  });
}

for (const feature of ["local-disk", "external-storage"]) {
  const name = feature === "local-disk" ? "Local" : "External";
  test(feature + ": replacing a same-named selection cancels confirm, rename and open", async () => {
    let identity = "before";
    const calls = [];
    const { store } = browser(feature, undefined, {
      ["list" + name + "Entries"]: async () => ({ entries: [{ path: "note", identity }], truncated: false }),
      ["delete" + name + "Entries"]: async (...args) => calls.push(args),
      ["rename" + name + "Entry"]: async (...args) => calls.push(args),
      ["open" + name + "Entry"]: async (...args) => calls.push(args),
      ["copy" + name + "Entries"]: async (...args) => calls.push(args),
    });
    store.browse("mount");
    await store.loadDirectory("");
    const snapshot = store.current().entries;
    identity = "after";
    await store.loadDirectory("");
    await store.deleteSelection(["note"], true, snapshot);
    await store.renameSelection("note", "other", snapshot);
    store.openSelection("note", "before");
    assert.equal(calls.length, 0);
    await store.copySelection(["note"], true);
    assert.deepEqual(JSON.parse(JSON.stringify(calls)), [["mount", ["note"], true, ["after"]]]);
  });

  test(feature + ": duplicate delete cannot reach native twice or remove the next folder's row", async () => {
    const calls = [];
    const job = Promise.withResolvers();
    const { store } = browser(feature, undefined, {
      ["list" + name + "Entries"]: async (device) => ({ entries: [{ path: "note", identity: device }], truncated: false }),
      ["delete" + name + "Entries"]: async (...args) => { calls.push(args); return job.promise; },
    });
    store.browse("first");
    await store.loadDirectory("");
    const snapshot = store.current().entries;
    const first = store.deleteSelection(["note"], true, snapshot);
    const duplicate = store.deleteSelection(["note"], true, snapshot);
    store.browse("next");
    await store.loadDirectory("");
    job.resolve();
    await Promise.all([first, duplicate]);
    assert.deepEqual(JSON.parse(JSON.stringify(calls)), [["first", ["note"], true, ["first"]]]);
    assert.equal(store.current().entries[0].identity, "next");
    assert.equal(store.current().notice, null);
  });
}

test("every locale explains limited operations and unverified recovery paths", () => {
  for (const t of [labels.zhCN, labels.en, labels.es, labels.ja, labels.ko]) {
    for (const [code, key] of [
      ["DISK_REMOVE_WITH_WINDOWS", "removeWithWindows"], ["DISK_LOCAL_ROOT", "localRoot"],
      ["DISK_CUT_IN_EXPLORER", "cutInExplorer"], ["DISK_DELETE_IN_EXPLORER", "deleteInExplorer"],
    ]) {
      assert.ok(t[key].length > 10);
      assert.equal(diskErrorText(code, t), t[key]);
    }
    assert.ok(t.recovery.unverified.length > 10);
    assert.equal(diskErrorText("sample", t), "sample");
  }
});
