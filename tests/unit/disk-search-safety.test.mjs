import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { isRiskyFile } from "../../src/features/external-storage/types.ts";

const read = (path) => readFileSync(new URL("../../" + path, import.meta.url), "utf8");
const search = read("src/features/disk-management/DiskSearch.tsx");

// Exercise the keyboard and open handlers with just one in-memory result.
async function keypress(key, { busy = false, composing = false, name = "report.txt", fail = false, stale = false } = {}) {
  const handlers = search.slice(search.indexOf("  const clear ="), search.indexOf("  const status ="));
  const opened = [], asked = [], errors = [];
  const requestRef = { current: 1 };
  let stopped = false;
  const fn = runInNewContext(stripTypeScriptTypes(handlers) + "\nonKeyDown", {
    busy, open: true, picked: null, ordered: [{ path: "sample/" + name, name }],
    actionRef: { current: false }, requestRef, setActionError: (msg) => { if (msg) errors.push(msg); },
    inspectEverythingPath: async () => {
      if (stale) requestRef.current += 1;
      if (fail) throw new Error("changed");
      return "original";
    },
    openEverythingPath: async ({ hit }) => opened.push(hit.path),
    onConfirmOpen: ({ hit, identity }) => asked.push([hit.path, identity]),
    isRiskyFile, setOpen: () => {},
  });
  fn({ key, ctrlKey: true, nativeEvent: { isComposing: composing },
    stopPropagation: () => { stopped = true; }, preventDefault: () => {} });
  await new Promise((resolve) => setImmediate(resolve));
  return { opened, asked, stopped, errors };
}

test("editing the search query cannot trigger file browser shortcuts", async () => {
  for (const key of ["v", "x", "c", "a", "Delete", "F2"]) assert.equal((await keypress(key)).stopped, true, key);
});

test("Enter ignores pending and composing queries, and asks before running a search hit", async () => {
  assert.deepEqual((await keypress("Enter", { busy: true })).opened, []);
  assert.deepEqual((await keypress("Enter", { composing: true })).opened, []);
  const risky = await keypress("Enter", { name: "sample.CMD" });
  assert.deepEqual(risky.opened, []);
  assert.deepEqual(risky.asked, [["sample/sample.CMD", "original"]]);
  assert.deepEqual((await keypress("Enter")).opened, ["sample/report.txt"]);
});

test("parsing an index reply does not probe result paths for metadata", () => {
  const ipc = read("src-tauri/src/everything/ipc.rs");
  assert.equal(ipc.includes("std::fs::metadata"), false);
  assert.ok(ipc.includes("absolute_path(&"));
});

test("stale selection and a failed identity check never open a search hit", async () => {
  assert.deepEqual((await keypress("Enter", { stale: true })).opened, []);
  const failed = await keypress("Enter", { fail: true });
  assert.deepEqual(failed.opened, []);
  assert.match(failed.errors[0], /changed/);
});

test("double-clicking reveal never bubbles to the row opener", () => {
  const start = search.indexOf("  const stopReveal =");
  const stop = runInNewContext(stripTypeScriptTypes(search.slice(start, search.indexOf("  const onKeyDown ="))) + "\nstopReveal");
  let opened = false, stopped = false;
  stop({ stopPropagation: () => { stopped = true; } });
  if (!stopped) opened = true;
  assert.equal(opened, false);
  assert.match(search, /onDoubleClick=\{stopReveal\}/);
});

test("a confirmed launch forwards its original identity once and surfaces a changed-file refusal", async () => {
  const panel = read("src/features/disk-management/DiskManagementPanel.tsx");
  const handlers = panel.slice(panel.indexOf("  const confirmOpen ="), panel.indexOf("  useLocalDiskWatcher(true)"));
  const errors = [], calls = [];
  const confirm = runInNewContext(stripTypeScriptTypes(handlers) + "\nconfirmOpen", {
    opening: { hit: { path: "sample/app" }, identity: "old" },
    submitting: { current: false }, setOpening: () => {}, setOpenError: (error) => errors.push(error),
    openEverythingPath: async ({ identity }) => {
      calls.push(identity);
      if (identity !== "new") throw new Error("file changed");
    },
  });
  await Promise.all([confirm(), confirm()]);
  assert.deepEqual(calls, ["old"]);
  assert.match(errors.at(-1), /file changed/);
});

for (const path of ["local-disk/LocalDiskPanel", "external-storage/ExternalStorageIslandPanel"]) {
  test(path + " isolates every search control but keeps file shortcuts active", () => {
    const panel = read("src/features/" + path + ".tsx");
    const start = panel.indexOf("    const onKeyDown = (event: KeyboardEvent)");
    const code = panel.slice(start, panel.indexOf('    window.addEventListener("keydown"', start));
    const calls = [];
    class Element {
      constructor(control) { this.control = control; }
      closest(selector) {
        return selector.split(", ").some((part) =>
          (part === ".disk-mgmt-search" && this.control !== "file") ||
          (part === "input" && this.control === "input") ||
          (part === "[role=listbox]" && ["close", "reveal", "result"].includes(this.control)));
      }
    }
    const entries = [{ path: "sample" }];
    const listener = runInNewContext(stripTypeScriptTypes(code) + "\nonKeyDown", {
      Element, document: { querySelector: () => null }, t: {}, selected: ["sample"], entries,
      state: { entries }, deleting: null, anchorRef: {},
      pasteIntoCurrent: () => calls.push("v"), copySelection: (_, cut) => calls.push(cut ? "x" : "c"),
      setSelected: () => calls.push("a"), startRename: () => calls.push("F2"),
      setDeleting: () => calls.push("Delete"),
    });
    const keys = ["v", "x", "c", "a", "F2", "Delete"];
    for (const control of ["input", "clear", "close", "reveal", "result", "file"]) {
      for (const key of [...keys, "ArrowDown", "ArrowUp", "Enter", "Escape", "Tab"]) {
        listener({ key, ctrlKey: key.length === 1, target: new Element(control), preventDefault() {} });
      }
      assert.deepEqual(calls, control === "file" ? keys : [], control);
    }
    assert.match(search, /className="disk-mgmt-search"/);
  });
}
