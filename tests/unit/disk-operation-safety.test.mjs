import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Only inspect the command wiring. Never run the native plugin or its hardware probes here.
const source = (path) => readFileSync(new URL(`../../src-tauri/src/${path}.rs`, import.meta.url), "utf8");

test("both media eject and dismount stop on a failed volume lock", () => {
  const eject = source("win32/volume_eject");
  assert.equal(/let _ = control\(&handle, FSCTL_LOCK_VOLUME\)/.test(eject), false);
  for (const code of ["IOCTL_STORAGE_EJECT_MEDIA", "FSCTL_DISMOUNT_VOLUME"]) {
    assert.ok(eject.includes(`release_volume(letter, ${code})`), code);
  }
  assert.ok(eject.includes("lock_then_release("));
});
