import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

// #252: tao keeps WS_CAPTION even with decorations=false, and Windows can paint
// the resulting white title bar behind the transparent stage after a repaint.
test("the island stage stays frameless on the owning thread", () => {
  const lib = read("../../src-tauri/src/lib.rs");
  assert.ok(lib.includes("run_on_main_thread"), "the native frame fix must be queued on the main thread");
  assert.ok(lib.includes("island_stage::install"), "the stage subclass must still be installed");
  assert.ok(lib.includes("stage_frame"), "a failed install must be logged");

  const stage = read("../../src-tauri/src/win32/island_stage.rs");
  assert.ok(stage.includes("pub(crate) fn enforce_frameless"), "frameless refresh helper is missing");
  assert.ok(/pub\(crate\) fn install[\s\S]*?enforce_frameless\(window\)/.test(stage),
    "install must strip the caption even when the subclass cannot be installed");
  assert.ok(/pub\(crate\) fn restore_transparency[\s\S]*?enforce_frameless\(window\)/.test(stage),
    "a DWM restart must not restore the caption");

  const island = read("../../src-tauri/src/island/mod.rs");
  const enforce = island.indexOf("enforce_frameless(hwnd)");
  const show = island.indexOf("window.show()");
  assert.ok(enforce > 0 && show > enforce, "show must re-strip the caption before displaying the stage");

  const config = JSON.parse(read("../../src-tauri/tauri.conf.json"));
  const main = config.app.windows.find((window) => window.label === "main");
  assert.equal(main.decorations, false, "the main window must stay undecorated");
});
