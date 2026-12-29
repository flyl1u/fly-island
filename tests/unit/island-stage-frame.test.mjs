import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

// #252: tao keeps WS_CAPTION even with decorations=false. apply_stage_geometry moves
// the window before install() strips the caption, so the first WM_NCPAINT paints a
// system-coloured title bar into the layered surface; style changes alone never erase it.
test("the island stage stays frameless on the owning thread", () => {
  const lib = read("../../src-tauri/src/lib.rs");
  assert.ok(lib.includes("run_on_main_thread"), "the native frame fix must be queued on the main thread");
  assert.ok(lib.includes("island_stage::install"), "the stage subclass must still be installed");
  assert.ok(lib.includes("island_stage::install_creation_guard"),
    "the CBT creation guard must be installed before Tauri creates its first window");
  assert.ok(lib.includes("stage_frame"), "a failed install must be logged");
  const cbtAt = lib.indexOf("island_stage::install_creation_guard");
  const builderAt = lib.indexOf("tauri::Builder::default()");
  assert.ok(cbtAt > 0 && builderAt > cbtAt,
    "the title bar must be stripped from CREATESTRUCTW before the first window is created");

  const stage = read("../../src-tauri/src/win32/island_stage.rs");
  assert.ok(stage.includes("pub(crate) fn enforce_frameless"), "frameless refresh helper is missing");
  assert.ok(stage.includes("pub(crate) fn refresh_stage_surface"), "surface erase helper is missing");
  assert.ok(stage.includes("fn refresh_dwm_frame"), "DWM frame rebuild helper is missing");
  assert.ok(/fn refresh_dwm_frame[\s\S]*?SWP_FRAMECHANGED/.test(stage),
    "the frame rebuild must use SWP_FRAMECHANGED");
  assert.ok(/pub\(crate\) fn refresh_stage_surface[\s\S]*?\n\}/.test(stage)
    && /pub\(crate\) fn refresh_stage_surface[\s\S]*?\n\}/.exec(stage)[0].includes("refresh_dwm_frame(window)"),
    "refresh_stage_surface must rebuild the DWM frame even when the style is already frameless");
  for (const flag of ["RDW_ERASE", "RDW_ERASENOW", "RDW_FRAME", "RDW_ALLCHILDREN", "InvalidateRect", "UpdateWindow"]) {
    assert.ok(stage.includes(flag), `the erase must use ${flag}`);
  }
  assert.ok(stage.includes("pub(crate) fn install_creation_guard"),
    "a thread-local CBT creation guard must be installed");
  assert.ok(/fn strip_caption_from_create_struct[\s\S]*?WS_CAPTION/.test(stage)
    && /fn creation_guard_proc[\s\S]*?HCBT_CREATEWND/.test(stage),
    "the CBT guard must strip WS_CAPTION from CREATESTRUCTW before CreateWindowExW");
  assert.ok(/pub\(crate\) fn install[\s\S]*?refresh_stage_surface\(window\)/.test(stage),
    "install must erase the caption even when the subclass cannot be installed");
  assert.ok(/pub\(crate\) fn restore_transparency[\s\S]*?enforce_frameless\(window\)/.test(stage),
    "a DWM restart must not restore the caption");
  assert.ok(/pub\(crate\) fn restore_transparency[\s\S]*?refresh_stage_surface\(window\)/.test(stage),
    "a DWM restart must erase the restored surface");
  assert.ok(/message == WM_NCPAINT[\s\S]*?return LRESULT\(0\)/.test(stage),
    "WM_NCPAINT must be swallowed at its source so tao's startup caption cannot paint into the layered surface");
  assert.ok(/message == WM_STYLECHANGED[\s\S]*?refresh_dwm_frame\(window\)/.test(stage),
    "a style rewrite must rebuild the DWM frame so a cached caption cannot resurface");
  assert.ok(stage.includes("pub(crate) fn stage_top_pixel"),
    "startup diagnostics must sample the composited top band");
  assert.ok(stage.includes("pub(crate) fn caption_pixels_present"),
    "the surface guard must detect a resurrected caption frame");

  const island = read("../../src-tauri/src/island/mod.rs");
  const enforce = island.indexOf("enforce_frameless(hwnd)");
  const show = island.indexOf("window.show()");
  const refresh = island.indexOf("refresh_stage_surface(hwnd)");
  assert.ok(enforce > 0 && show > enforce, "show must re-strip the caption before displaying the stage");
  assert.ok(refresh > show, "the layered surface must be erased after the first show");
  assert.ok(island.includes("deferred_refresh"),
    "a geometry-neutral deferred frame rebuild must cover WebView2's first composition");
  assert.ok(island.includes("pub(crate) fn start_stage_surface_guard"),
    "a top-band guard must heal any later DWM caption-frame resurrection");
  assert.ok(read("../../src-tauri/src/lib.rs").includes("island::start_stage_surface_guard"),
    "the surface guard must be started at setup");

  const config = JSON.parse(read("../../src-tauri/tauri.conf.json"));
  const main = config.app.windows.find((window) => window.label === "main");
  assert.equal(main.decorations, false, "the main window must stay undecorated");
  assert.equal(main.visible, false, "the main window must be shown only after the frame fix");
});
