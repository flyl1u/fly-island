import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Only inspect the command wiring. Never run the native plugin or its hardware probes here.
const source = (path) => readFileSync(new URL(`../../src-tauri/src/${path}.rs`, import.meta.url), "utf8");

test("card removal checks the allow request and PnP vetoes cannot force a dismount", () => {
  const eject = source("win32/volume_eject");
  assert.doesNotMatch(eject, /FSCTL_DISMOUNT_VOLUME|remount\(|let _ = control|request_eject_from/);
  assert.match(eject, /send\(FSCTL_LOCK_VOLUME\)[\s\S]*send\(IOCTL_STORAGE_MEDIA_REMOVAL\)[\s\S]*send\(IOCTL_STORAGE_EJECT_MEDIA\)/);
  assert.ok(eject.includes("Presence::Unknown => return Err"));
  assert.equal(eject.match(/Some\(&mut returned\)/g)?.length, 3);
  const remove = eject.slice(eject.indexOf("pub(crate) fn eject_volume("));
  const recheck = remove.indexOf("if identify(letter, &identity.mount)");
  assert.ok(recheck >= 0 && recheck < remove.indexOf("release_card("));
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
  const rename = transfer.slice(transfer.indexOf("pub(crate) fn rename("), transfer.indexOf("pub(crate) fn delete_file("));
  assert.match(rename, /RootDirectory = handle\(&parent\.0\)/);
  assert.match(rename, /NtSetInformationFile\([\s\S]*FileRenameInformation,/);
  assert.doesNotMatch(rename, /SetFileInformationByHandle|ReplaceIfExists\s*=\s*true|fs::rename/);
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

test("file operations reject missing identities and cannot fall back to recursive or shell deletion", () => {
  const entries = source("external_storage/entries");
  const paste = source("external_storage/paste");
  const native = source("win32/disk_transfer");
  assert.doesNotMatch(entries, /remove_dir_all|remove_file|set_permissions|delete_to_recycle_bin/);
  assert.match(entries, /permitted_delete\(relatives\.len\(\), permanent\)\?/);
  assert.match(entries, /stamp\.token\(device_id, relative\)\? != identity/);
  assert.match(native, /FileDispositionInfo,/);
  assert.match(paste, /verify_selection\(&sources, sequence, cut\)\?/);
});

test("parent handles admit the relative target open without sharing file writes or any deletes", () => {
  const transfer = source("win32/disk_transfer");
  assert.ok(transfer.includes("FILE_TRAVERSE | FILE_READ_ATTRIBUTES | SYNCHRONIZE"));
  assert.ok(transfer.includes("FILE_SHARE_READ | FILE_SHARE_WRITE"));
  assert.doesNotMatch(transfer, /FILE_SHARE_DELETE/);
  assert.match(transfer, /FILE_GENERIC_READ \| FILE_GENERIC_WRITE \| DELETE, FILE_SHARE_READ/);
  assert.match(transfer, /FILE_GENERIC_READ, FILE_SHARE_READ/);
});

test("recovery paths follow successful renames and uncertain rows warn against cleanup", () => {
  const logic = source("external_storage/publication").replaceAll("\r\n", "\n");
  const paste = source("external_storage/paste");
  const panel = readFileSync(new URL("../../src/features/disk-management/DiskManagementPanel.tsx", import.meta.url), "utf8");
  assert.ok(logic.includes("step(KeepOriginal)?;\n        locations.backup = true;"));
  assert.ok(logic.includes("locations.staging = false;"));
  assert.ok(logic.includes("step(Restore)?;\n                locations.backup = false;"));
  assert.ok(paste.includes("row.backup = locations.backup.then("));
  assert.ok(paste.includes("verify_copies(&completed,"));
  assert.ok(panel.includes('row.status === "check"') && panel.includes("review.unverified"));
});

test("removal requires the full partition layout, matching extent and exact mount list before either request", () => {
  const eject = source("win32/volume_eject");
  const start = eject.indexOf("pub(crate) fn eject_volume(");
  const guard = eject.indexOf("check_scope(identity)", start);
  assert.ok(guard > start && guard < eject.indexOf("release_card(", start) && guard < eject.indexOf("request_eject_once(", start));
  for (const name of ["IOCTL_DISK_GET_DRIVE_LAYOUT_EX", "IOCTL_VOLUME_GET_VOLUME_DISK_EXTENTS",
    "GetVolumePathNamesForVolumeNameW", "DISK_REMOVE_WITH_WINDOWS"]) assert.ok(eject.includes(name), name);
  assert.ok(!eject.includes("fn check_siblings("));
});
