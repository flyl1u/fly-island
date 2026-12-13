import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeWindowTopmostPreferences } from "../../src/features/window-topmost/storage.ts";

test("window pinning starts without a shortcut and migrates the former implicit default", () => {
  assert.equal(normalizeWindowTopmostPreferences(undefined).shortcut, "");
  assert.deepEqual(normalizeWindowTopmostPreferences({ shortcut: "Ctrl+Win+T", showBorder: false, playSound: true }), {
    shortcut: "", showBorder: false, playSound: true, excludedApps: [],
  });
});

test("window pinning keeps custom keys, including the former default if explicitly selected", () => {
  assert.equal(normalizeWindowTopmostPreferences({ shortcut: "Ctrl+Alt+T" }).shortcut, "Ctrl+Alt+T");
  assert.equal(normalizeWindowTopmostPreferences({ shortcut: "Ctrl+Win+T", shortcutChosen: true }).shortcut, "Ctrl+Win+T");
  assert.equal(normalizeWindowTopmostPreferences({ shortcut: "", shortcutChosen: true }).shortcut, "");
});
