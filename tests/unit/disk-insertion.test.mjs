import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { answerYes, initialState, transitionOnSnapshot } from "../../src/features/external-storage/state.ts";

const hook = stripTypeScriptTypes(readFileSync(
  new URL("../../src/windows/island/useExternalStorageAlerts.ts", import.meta.url), "utf8",
)).replace(/^import .*$/gm, "").replace("export function", "function");

function mount({ autoOpen = true, visible = true, quiet = false, page = null } = {}) {
  const calls = [];
  const state = { preferences: { autoOpen }, pendingIds: ["new"] };
  const announced = { current: null };
  let cleanup;
  const context = {
    pluginPageId: (id) => "plugin:" + id,
    useExternalStorage: () => state,
    useEffect: (run) => { cleanup = run(); },
    useRef: () => announced,
    isIslandVisible: () => Promise.resolve(visible),
    setDiskTab: (tab) => calls.push(tab),
  };
  const render = runInNewContext(hook + "\nuseExternalStorageAlerts", context);
  const rerender = () => {
    cleanup?.();
    render({ pluginPages: [{ id: "externalStorage" }] }, quiet, page ? "expanded" : "collapsed",
      page, (target) => calls.push(target));
  };
  rerender();
  return { calls, rerender, state };
}

test("the pending insert selects the external tab before the lazy panel mounts, once", async () => {
  const { calls, rerender } = mount();
  await Promise.resolve();
  rerender();
  await Promise.resolve();
  assert.deepEqual(calls, ["external", "plugin:externalStorage"]);
});

test("quiet, hidden, disabled, another page and a stale visibility check cannot steal the tab", async () => {
  const mounts = [{ quiet: true }, { visible: false }, { autoOpen: false }, { page: "todo" }].map(mount);
  const stale = mount();
  stale.state.pendingIds = [];
  stale.rerender();
  await Promise.resolve();
  for (const view of [...mounts, stale]) assert.deepEqual(view.calls, []);
});

test("old ignore keys migrate only when unambiguous, never muting a second clone", () => {
  const make = (slot) => ({ id: slot + ":00000001-card", serial: 1, label: "card", letter: slot });
  const first = make("slot1"), second = make("slot2");
  const before = initialState({ autoOpen: true }, ["00000001-card"]);
  const ignored = transitionOnSnapshot(before, { devices: [first] });
  assert.deepEqual(ignored.ignoredIds, [first.id]);
  assert.deepEqual(ignored.pendingIds, []);
  assert.deepEqual(transitionOnSnapshot(ignored, { devices: [first, second] }).pendingIds, [second.id]);
  assert.deepEqual(transitionOnSnapshot(before, { devices: [first, second] }).pendingIds, [first.id, second.id]);
});

test("a replacement mount with identical label and serial invalidates every old answer", () => {
  const first = { id: "slot:00000001-card:guid-1:instance", serial: 1, label: "card", letter: "slot" };
  const second = { ...first, id: "slot:00000001-card:guid-3:instance" };
  const browsing = answerYes(transitionOnSnapshot(initialState({}, []), { devices: [first] }), first.id);
  const after = transitionOnSnapshot({
    ...browsing, ignoredIds: [first.id], entries: [{ name: "note" }], pasteConflict: { planId: "old" },
  }, { devices: [second] });
  assert.equal(after.browsingId, null);
  assert.deepEqual(after.pendingIds, [second.id]);
  assert.deepEqual(after.entries, []);
  assert.equal(after.pasteConflict, null);
});

test("unknown removal, concurrent confirmation and stale instance cannot signal safe removal", async () => {
  const code = stripTypeScriptTypes(readFileSync(
    new URL("../../src/features/external-storage/store.ts", import.meta.url), "utf8",
  )).replace(/^import [^;]+;/gm, "").replace(/^export /gm, "");
  const request = Promise.withResolvers();
  const attempted = [];
  const store = runInNewContext(code + "\n({ ejectDevice, applySnapshot, current: () => state })", {
    initialState, transitionOnSnapshot, loadPreferences: () => ({}), loadIgnored: () => [],
    saveIgnored: () => {}, setTimeout: () => 1,
    ejectExternalDevice: (id) => { attempted.push(id); return request.promise; },
  });
  store.applySnapshot({ devices: [{ id: "old" }] });
  const first = store.ejectDevice("old");
  const second = store.ejectDevice("old");
  request.reject("Unknown removal");
  await Promise.all([first, second]);
  assert.equal(store.current().notice, null);
  assert.equal(store.current().error, "Unknown removal");
  store.applySnapshot({ devices: [{ id: "replacement" }] });
  await store.ejectDevice("old");
  assert.deepEqual(attempted, ["old"]);
});
