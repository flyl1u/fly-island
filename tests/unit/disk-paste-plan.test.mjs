import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";
import * as transitions from "../../src/features/external-storage/state.ts";

// Only the stores' state machines run. No browser, file plugin, clipboard or device APIs.
function browser(feature) {
  const local = feature === "local-disk";
  const code = stripTypeScriptTypes(readFileSync(
    new URL(`../../src/features/${feature}/store.ts`, import.meta.url), "utf8",
  )).replace(/^import [^;]+;/gm, "").replace(/^export /gm, "");
  const plan = Promise.withResolvers();
  const calls = [];
  const name = local ? "Local" : "External";
  const store = runInNewContext(code + `
    ({ browse: ${local ? "browseDrive" : "browseDevice"}, loadDirectory,
       pasteIntoCurrent, answerPasteConflict, current: () => state })
  `, {
    ...transitions,
    loadIgnored: () => [],
    loadPreferences: () => ({}),
    setTimeout: () => 1, clearTimeout: () => {},
    [`list${name}Entries`]: async () => ({ entries: [], truncated: false }),
    [`plan${name}Paste`]: () => plan.promise,
    [`read${name}Clipboard`]: async () => ({ count: 0, cut: false }),
    [`paste${name}Entries`]: async (...args) => {
      calls.push(args);
      return { copied: 1, moved: 0, skipped: 0, partial: 0 };
    },
  });
  const finish = (conflicts = []) => plan.resolve({ items: 1, cut: false, planId: "checked", conflicts });
  return { store, calls, finish };
}

for (const feature of ["local-disk", "external-storage"]) {
  test(`${feature}: the volume root cannot be a paste destination`, async () => {
    const { store, calls, finish } = browser(feature);
    store.browse("first");
    await store.loadDirectory("");
    finish();
    await store.pasteIntoCurrent("_copy");
    assert.equal(calls.length, 0);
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
    finish([{ source: "sample" }]);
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
      finish(clash ? [{ source: "sample" }] : []);
      await store.pasteIntoCurrent("_copy");
      if (clash) await store.answerPasteConflict("replace", false);
      assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
        ["first", "notes", clash ? { sample: "replace" } : {}, "_copy", "checked"],
      ]);
    });
  }
}
