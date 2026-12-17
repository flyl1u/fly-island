import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { callback } from "../../scripts/release/bundle-sign-command.mjs";

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "island bundle "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function put(name, value) {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, value);
    return path;
  }
  return { root, put, release: join(root, "release"), phase: "collect", format: "nsis", version: "1.2.3" };
}

test("public-only overlay pins canonical key text, version and official endpoints without loading a private key", (t) => {
  const { root, put } = fixture(t);
  const script = fileURLToPath(new URL("../../scripts/release/prepare-release-config.mjs", import.meta.url));
  const base = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
  put("src-tauri/tauri.conf.json", JSON.stringify(base));
  put("package.json", JSON.stringify({ version: base.version }));
  put("src-tauri/Cargo.toml", 'version = "' + base.version + '"');
  const run = (overrides = {}, args = ["--ci-pubkey-only"]) => spawnSync(process.execPath, [script, ...args], {
    cwd: root, encoding: "utf8", env: { SystemRoot: process.env.SystemRoot, TAURI_UPDATER_PUBKEY: "\uFEFF  fixture\n",
      TAURI_UPDATER_PUBKEY_SHA256: createHash("sha256").update("fixture").digest("hex"), ...overrides },
  });
  const overlay = () => JSON.parse(readFileSync(join(root, "src-tauri/tauri.release.conf.json"), "utf8"));
  assert.equal(run().status, 0);
  assert.equal(overlay().bundle.createUpdaterArtifacts, false);
  assert.equal(overlay().version, base.version);
  assert.deepEqual(overlay().plugins.updater, { pubkey: "fixture", endpoints: base.plugins.updater.endpoints });
  for (const key of ["TAURI_RELEASE_VERSION", "TAURI_UPDATER_ENDPOINTS", "TAURI_UPDATER_PUBKEY_SHA256"]) {
    assert.notEqual(run({ [key]: "wrong" }).status, 0);
  }
  assert.notEqual(run({ TAURI_UPDATER_PUBKEY: "" }).status, 0);
  assert.equal(run({}, []).status, 0);
  assert.equal(overlay().bundle.createUpdaterArtifacts, true);
  put("src-tauri/Cargo.toml", 'version = "9.9.9"');
  assert.notEqual(run().status, 0);
});

test("collect captures both patched programs and NSIS temp uninstaller, replay replaces each only after a byte match", (t) => {
  const opts = fixture(t);
  const { root, put } = opts;
  const samples = [
    ["nsis", "release/fly-island.exe", "nsis/fly-island.exe", "__TAURI_BUNDLE_TYPE_VAR_NSS"],
    ["msi", "release/fly-island.exe", "msi/fly-island.exe", "__TAURI_BUNDLE_TYPE_VAR_MSI"],
    ["nsis", "tmp/nst1F2.tmp", "nsis/uninstall.exe", "MZ--NullsoftInst"],
  ];
  for (const [format, name, key, bytes] of samples) {
    callback(put(name, bytes), { ...opts, format });
    assert.equal(readFileSync(join(root, "inner-unsigned", key), "utf8"), bytes);
    put("inner-signed/" + key, bytes + "signed");
  }
  put("raw/pre-sign-hashes.json", readFileSync(join(root, "collect.json")));
  for (const [format, name, , bytes] of samples) {
    const replay = { ...opts, format, phase: "replay" };
    assert.throws(() => callback(put(name, bytes + "drift"), replay), /hash changed/);
    const path = put(name, bytes);
    callback(path, replay);
    assert.equal(readFileSync(path, "utf8"), bytes + "signed");
    assert.throws(() => callback(put(name, bytes), replay), /Duplicate/);
  }
});

test("unexpected callbacks, swapped markers and premature signatures fail closed while tool DLLs and outer bytes stay intact", (t) => {
  const opts = fixture(t);
  const { put } = opts;
  for (const name of ["release/other.exe", "tmp/random.tmp", "other/nst123.tmp", "tmp/uninstall.exe",
    "release/nsis/x64/Plugins/x86-unicode/other.dll", "release/bundle/nsis/not-fly-island_1.2.3_x64-setup.exe"]) {
    assert.throws(() => callback(put(name, "MZ--NullsoftInst"), opts), /Unexpected/);
  }
  for (const marker of ["MSI", "UNK", "NONE"]) {
    assert.throws(() => callback(put("release/fly-island.exe", "__TAURI_BUNDLE_TYPE_VAR_" + marker), opts), /marker/);
  }
  for (const [format, name] of [
    ["nsis", "nsis/x64/Plugins/x86-unicode/System.dll"], ["msi", "wix/x64/wix/WixUIExtension.dll"],
    ["nsis", "bundle/nsis/fly-island_1.2.3_x64-setup.exe"], ["msi", "bundle/msi/fly-island_1.2.3_x64_en-US.msi"],
  ]) {
    const file = put("release/" + name, "original");
    callback(file, { ...opts, format });
    assert.equal(readFileSync(file, "utf8"), "original");
  }
  put("release/fly-island.exe.sig", "old");
  assert.throws(() => callback(put("release/fly-island.exe", "__TAURI_BUNDLE_TYPE_VAR_NSS"), opts), /premature/);
});
