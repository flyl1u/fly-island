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

test("Windows Installer returns a scalar ProductVersion and releases the database immediately", { skip: process.platform !== "win32" }, (t) => {
  const { root } = fixture(t);
  // Exercise the real Windows Installer COM API with a metadata-only MSI. Stub only the certificate check.
  const script = `
    $ErrorActionPreference = 'Stop'
    $installer = New-Object -ComObject WindowsInstaller.Installer
    $db = $installer.OpenDatabase($env:FIXTURE, 3)
    try {
      foreach ($sql in 'CREATE TABLE \`Property\` (\`Property\` CHAR(72) NOT NULL, \`Value\` CHAR(0) NOT NULL LOCALIZABLE PRIMARY KEY \`Property\`)',
                       'INSERT INTO \`Property\` (\`Property\`, \`Value\`) VALUES (''ProductVersion'', ''3.7.1'')') {
        $query = $db.OpenView($sql)
        try { [void]$query.Execute() } finally {
          [void]$query.Close()
          [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($query)
        }
      }
      [void]$db.Commit()
    } finally {
      [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($db)
      [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($installer)
    }
    function Get-AuthenticodeSignature([string]$LiteralPath) {
      $eku = @{ Oid = @{ Value = '2.5.29.37' }; EnhancedKeyUsages = @{ Value = '1.3.6.1.5.5.7.3.3' } }
      return @{ Status = 'Valid'; SignatureType = 'Authenticode'; SignerCertificate = @{ Thumbprint = 'fixture'; Extensions = @($eku) } }
    }
    . ./scripts/release/verify-authenticode.ps1 -Mode ephemeral -ExpectedThumbprint fixture -Path $env:FIXTURE -Version 3.7.1
    $value = Get-MsiProductVersion $env:FIXTURE
    if ($value -isnot [string] -or $value -cne '3.7.1') { throw 'Expected exactly one version string' }
    [IO.File]::Open($env:FIXTURE, 'Open', 'ReadWrite', 'None').Dispose()
  `;
  const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    env: { SystemRoot: process.env.SystemRoot, FIXTURE: join(root, "fixture.msi") }, windowsHide: true, encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
});

test("makensis can vary drive-letter and directory casing only for the same Windows TEMP", { skip: process.platform !== "win32" }, (t) => {
  const opts = fixture(t);
  const bytes = "MZ--NullsoftInst";
  const path = opts.put("tmp/nstCAFE.tmp", bytes);
  const otherCase = path.replace(/^[A-Za-z]/, (drive) => drive === drive.toUpperCase() ? drive.toLowerCase() : drive.toUpperCase())
    .replace(/\\tmp\\nstCAFE/, "\\TMP\\nstCAFE");
  callback(otherCase, opts);
  assert.equal(readFileSync(join(opts.root, "inner-unsigned/nsis/uninstall.exe"), "utf8"), bytes);
  assert.throws(() => callback(opts.put("tmp-other/nstCAFE.tmp", bytes), opts), /Unexpected/);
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
