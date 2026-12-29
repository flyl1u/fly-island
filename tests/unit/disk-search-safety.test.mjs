import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { isRiskyFile } from "../../src/features/external-storage/types.ts";

const read = (path) => readFileSync(new URL("../../" + path, import.meta.url), "utf8");
const search = read("src/features/disk-management/DiskSearch.tsx");

// Exercise the keyboard and open handlers with just one in-memory result.
function keypress(key, { busy = false, composing = false, name = "report.txt" } = {}) {
  const handlers = search.slice(search.indexOf("  const clear ="), search.indexOf("  const status ="));
  const opened = [], asked = [];
  let stopped = false;
  const fn = runInNewContext(stripTypeScriptTypes(handlers) + "\nonKeyDown", {
    busy, open: true, picked: null, ordered: [{ path: "sample/" + name, name }],
    openEverythingPath: async (path) => opened.push(path),
    onConfirmOpen: (hit) => asked.push(hit.path),
    isRiskyFile, setOpen: () => {},
  });
  fn({ key, ctrlKey: true, nativeEvent: { isComposing: composing },
    stopPropagation: () => { stopped = true; }, preventDefault: () => {} });
  return { opened, asked, stopped };
}

test("editing the search query cannot trigger file browser shortcuts", () => {
  for (const key of ["v", "x", "c", "a", "Delete", "F2"]) assert.equal(keypress(key).stopped, true, key);
});

test("Enter ignores pending and composing queries, and asks before running a search hit", () => {
  assert.deepEqual(keypress("Enter", { busy: true }).opened, []);
  assert.deepEqual(keypress("Enter", { composing: true }).opened, []);
  const risky = keypress("Enter", { name: "sample.CMD" });
  assert.deepEqual(risky.opened, []);
  assert.deepEqual(risky.asked, ["sample/sample.CMD"]);
  assert.deepEqual(keypress("Enter").opened, ["sample/report.txt"]);
});

test("parsing an index reply does not probe result paths for metadata", () => {
  const ipc = read("src-tauri/src/everything/ipc.rs");
  assert.equal(ipc.includes("std::fs::metadata"), false);
  assert.ok(ipc.includes("absolute_path(&"));
});
