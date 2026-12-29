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

test("paste and rollback never discard an unowned destination or hide the original", () => {
  const paste = source("external_storage/paste");
  for (const unsafe of ["file_op::hide(", "remove_any(&target)", "remove_any(target)",
    "fs::rename(", "fs::copy(", "fs::create_dir_all(to)", "remove_any(from)"]) {
    assert.equal(paste.includes(unsafe), false, unsafe);
  }
  assert.doesNotMatch(paste, /remove_file|remove_dir|copy_then_remove|rename_new|copy_new/);
  const transfer = source("win32/disk_transfer");
  assert.match(transfer, /NtCreateFile\([\s\S]*FILE_CREATE,/);
  assert.match(transfer, /SetFileInformationByHandle\(handle\(&self.0\), FileRenameInfo/);
  assert.match(paste, /Step::VerifyBackup => original_handle\(\)\?\.verify\(&backup\)/);
});

test("execution checks the plan and cut cleanup checks the open clipboard generation", () => {
  const paste = source("external_storage/paste");
  const run = paste.slice(paste.indexOf("pub(crate) fn paste_into("), paste.indexOf("fn destination_path("));
  const verify = run.indexOf("verify_plan(");
  assert.ok(run.indexOf("consume(") >= 0 && run.indexOf("consume(") < verify);
  assert.ok(verify >= 0 && verify < run.indexOf("for item in"));
  assert.match(run, /if clipboard\.sequence\(\) == [^\n]+\{\s*clipboard\.clear\(\);/);
});
