import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";

const read = (path) => readFileSync(new URL("../../" + path, import.meta.url), "utf8");

// Only invoke the typed API wrappers, with no Tauri, desktop or filesystem adapter.
function api(feature, names) {
  const source = stripTypeScriptTypes(read("src/features/" + feature + "/api.ts"))
    .replace(/^import [^;]+;/gm, "").replace(/^export /gm, "");
  return runInNewContext(source + "\n({" + names.join(",") + "})", {
    invoke: (name, args) => ({ name, args }),
  });
}

function check(module, call, args) {
  const native = read("src-tauri/src/" + module + "/mod.rs");
  const start = native.indexOf("async fn " + call.name + "(");
  assert.notEqual(start, -1, call.name);
  assert.ok(native.includes("crate::" + module + "::" + call.name + ","), call.name);
  const signature = native.slice(start, native.indexOf(") ->", start));
  const keys = [...signature.matchAll(/\b([a-z_]+): /g)]
    .map(([, name]) => name.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase()))
    .filter((name) => name !== "window");
  assert.deepEqual(keys.sort(), Object.keys(args).sort(), call.name);
  assert.deepEqual(JSON.parse(JSON.stringify(call.args)), args);
}

test("selected rows carry identity from both disk pages through the shared IPC contract", () => {
  const actions = ["renameExternalEntry", "copyExternalEntries", "deleteExternalEntries",
    "openExternalEntry", "revealExternalEntry", "startExternalStorageDrag", "pasteExternalEntries"];
  const host = api("external-storage", actions);
  const aliases = read("src/features/local-disk/api.ts");
  for (const action of actions) assert.ok(aliases.includes("= " + action + ";"), action);
  const single = { deviceId: "mount", path: "item", identity: "original" };
  const many = { deviceId: "mount", paths: ["item"], identities: ["original"] };
  const checkFile = (call, args) => check("external_storage", call, args);
  checkFile(host.renameExternalEntry("mount", "item", "other", "original"), { ...single, newName: "other" });
  checkFile(host.openExternalEntry("mount", "item", "original"), single);
  checkFile(host.revealExternalEntry("mount", "item", "original"), single);
  checkFile(host.copyExternalEntries("mount", ["item"], true, ["original"]), { ...many, cut: true });
  checkFile(host.deleteExternalEntries("mount", ["item"], true, ["original"]), { ...many, permanent: true });
  checkFile(host.startExternalStorageDrag("mount", ["item"], ["original"]), many);
  checkFile(host.pasteExternalEntries("mount", "folder", {}, "_copy", "once"), {
    deviceId: "mount", path: "folder", choices: {}, copySuffix: "_copy", planId: "once",
  });
});

test("the search action binds the displayed hit and inspected identity through IPC", () => {
  const search = api("disk-management", ["inspectEverythingPath", "openEverythingPath", "revealEverythingPath"]);
  const hit = { path: "memory/item", name: "item", size: 10, isDir: false, modifiedMs: 15 };
  const checked = { hit, identity: "original" };
  check("everything", search.inspectEverythingPath(hit), { hit });
  check("everything", search.openEverythingPath(checked), checked);
  check("everything", search.revealEverythingPath(checked), checked);
});
