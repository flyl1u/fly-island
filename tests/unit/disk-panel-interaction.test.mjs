import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  isPanelBackground, panelBackgroundHandlers,
} from "../../src/features/external-storage/panelBackground.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const EXTERNAL_PANEL = "../../src/features/external-storage/ExternalStorageIslandPanel.tsx";
const LOCAL_PANEL = "../../src/features/local-disk/LocalDiskPanel.tsx";

/** The handler only needs `instanceof HTMLElement` and `closest`. */
class FakeElement {
  constructor(match = null) { this.match = match; }
  closest() { return this.match; }
}
globalThis.HTMLElement = FakeElement;

test("background navigation clears selection and goes up only on empty space", () => {
  assert.equal(isPanelBackground(null), false);
  assert.equal(isPanelBackground(new FakeElement()), true);
  assert.equal(isPanelBackground(new FakeElement({})), false);

  let cleared = 0;
  let ups = 0;
  const handlers = panelBackgroundHandlers(() => { ups += 1; }, () => { cleared += 1; });
  const event = (blank) => ({ target: blank ? new FakeElement() : new FakeElement({}) });

  handlers.onClick(event(false));
  handlers.onDoubleClick(event(false));
  assert.equal(cleared, 0);
  assert.equal(ups, 0, "rows/buttons/menus must own their own double click");

  handlers.onClick(event(true));
  assert.equal(cleared, 1);
  assert.equal(ups, 0, "a single click never navigates");

  handlers.onDoubleClick(event(true));
  assert.equal(cleared, 2);
  assert.equal(ups, 1);
});

test("both disk-management file pages use the shared background handlers", () => {
  for (const path of [EXTERNAL_PANEL, LOCAL_PANEL]) {
    const source = read(path);
    assert.ok(source.includes("panelBackgroundHandlers(goUp"), `${path} lost the shared navigation`);
    assert.ok(source.includes("{...background}"), `${path} does not spread the handlers onto its section`);
    assert.ok(!source.includes("const onBlank ="), `${path} kept a private blank-target check`);
    assert.ok(source.includes('className="ext-storage-panel ext-storage-panel--files"'),
      `${path} lost the shared file-page class`);
    assert.ok(source.includes('title={t.upHint}'), `${path} lost the up-navigation hint`);
    assert.ok(source.includes('onDoubleClick={(event) => event.stopPropagation()}'),
      `${path} lets the drive switch menu double click bubble into goUp`);
  }
});

test("file operations stay paired across the two panels", () => {
  const external = read(EXTERNAL_PANEL);
  const local = read(LOCAL_PANEL);
  // Shared Explorer-style editing, navigation and OLE drag behaviour.
  for (const token of [
    "copySelection", "pasteIntoCurrent", "renameSelection", "deleteSelection", "dragSelection",
    "revealSelection", "openSelection", "enterFolder", "goUp", "requestDelete", "activate",
    "event.ctrlKey", "event.key === \"F2\"", "event.key === \"Delete\"",
    "ext-storage-actions--file", "ext-storage-error", "ext-storage-toast",
  ]) {
    assert.ok(external.includes(token), `external panel lost ${token}`);
    assert.ok(local.includes(token), `local panel lost ${token}`);
  }
  // Refresh is guarded by busy on both toolbars.
  for (const path of ["../../src/features/external-storage/ExternalStorageToolbar.tsx",
    "../../src/features/local-disk/LocalDiskToolbar.tsx"]) {
    const source = read(path);
    assert.ok(/disabled=\{state\.busy\} onClick=\{\(\) => void loadDirectory/.test(source),
      `${path} refresh button is not guarded by busy`);
    for (const token of ["goUp", "loadDirectory", "pasteIntoCurrent", "setPreferences",
      "openCurrentFolderInExplorer", "ext-storage-selected", "ArrowUpDown", "ext-storage-toolbar__spacer"]) {
      assert.ok(source.includes(token), `${path} lost ${token}`);
    }
  }
});

test("the differences between the two pages are deliberate", () => {
  const external = read(EXTERNAL_PANEL);
  const local = read(LOCAL_PANEL);
  const externalHome = read("../../src/features/external-storage/ExternalStorageHome.tsx");
  const localHome = read("../../src/features/local-disk/LocalDiskHome.tsx");
  // Eject and insert-time asking belong to removable media only.
  assert.ok(externalHome.includes("t.ejectAction"));
  assert.ok(!localHome.includes("ejectAction"));
  assert.ok(external.includes("ExternalStorageAsk"));
  assert.ok(!local.includes("ExternalStorageAsk"));
  assert.ok(external.includes("padRight"));
  assert.ok(!local.includes("padRight"));
  // Beyond four volumes local disks fold, external volumes scroll (by design).
  assert.ok(localHome.includes("local-disk-fold"));
  assert.ok(externalHome.includes("ext-storage-homes--scroll"));
});
