import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  artifactName, innerNames, installers, releaseArtifact, repo, sha256, unpack, verifyArchive, verifyProvenance, verifySource,
} from "../../scripts/release/release-origin.mjs";
import { assertTagAvailable, checkDraft, signFile, updateBeta, verifyUpdater } from "../../scripts/release/release-signed.mjs";

const sha = "a".repeat(40), version = "1.2.3-beta.4", tag = "v" + version;
const nsis = "fly-island_" + version + "_x64-setup.exe", msi = "fly-island_1.2.3.4_x64_en-US.msi";
const run = {
  id: 42, repository: { full_name: repo }, head_repository: { full_name: repo }, path: ".github/workflows/release.yml",
  event: "workflow_dispatch", head_branch: tag, head_sha: sha, status: "completed", conclusion: "success", run_attempt: 1,
};
const artifact = { name: artifactName, id: 99, expired: false };
const digest = sha256("fixture");

test("only a fresh successful release dispatch for the verified tag and official artifact can be downloaded", () => {
  const lookup = (overrides, assets = [artifact]) => releaseArtifact("42", version, sha, (path) =>
    path.endsWith("/42") ? { ...run, ...overrides } : { total_count: assets.length, artifacts: assets });
  assert.deepEqual(lookup({}), artifact);
  for (const invalid of [{ repository: {} }, { head_repository: {} }, { head_sha: "b".repeat(40) }, { head_branch: "main" },
    { run_attempt: 2 }, { event: "pull_request" }, { path: ".github/workflows/ci.yml" }, { conclusion: "failure" }]) {
    assert.throws(() => lookup(invalid), /Wrong/);
  }
  for (const assets of [[], [artifact, artifact], [{ ...artifact, expired: true }],
    [{ ...artifact, name: "fly-island-test-signed-windows-x64" }], [{ ...artifact, name: "dry-run" }]]) {
    assert.throws(() => lookup({}, assets), /artifact/);
  }
});

test("annotated tags resolve to main and the exact push workflow and check must succeed", () => {
  const query = (path) => {
    if (path.startsWith("git/ref/tags/")) return { object: { type: "tag", sha: "b".repeat(40) } };
    if (path.startsWith("git/")) return { object: { type: "commit", sha } };
    if (path.startsWith("actions/workflows/ci.yml/")) return { workflow_runs: [
      { ...run, id: 9, event: "push", path: ".github/workflows/ci.yml", head_branch: "main" },
    ] };
    return { jobs: [{ ...run, name: "check" }] };
  };
  // Use an existing release note even on a development branch before its next notes have landed.
  const v = "3.7.1";
  verifySource(v, sha, query);
  for (const [part, bad] of [["git/tags/", { object: { type: "commit", sha: "wrong" } }],
    ["actions/workflows/", { workflow_runs: [run] }], ["actions/runs/", { jobs: [{ ...run, name: "check", conclusion: "skipped" }] }]]) {
    assert.throws(() => verifySource(v, sha, (path) => path.startsWith(part) ? bad : query(path)));
  }
});

test("archive digest, exact names, request identities, mode and per-file hashes are mandatory", () => {
  verifyArchive(Buffer.from("fixture"), "sha256:" + digest);
  assert.throws(() => verifyArchive(Buffer.from("changed"), "sha256:" + digest), /digest/);
  const names = ["provenance.json", nsis, msi];
  assert.deepEqual(installers(names, version), [nsis, msi]);
  for (const unsafe of [[...names, "extra"], [...names, nsis + ".sig"], ["provenance.json", nsis, "../" + msi],
    ["provenance.json", nsis, "C:\\" + msi], [nsis, nsis, msi]]) {
    assert.throws(() => installers(unsafe, version), /Unsafe/);
  }
  const record = { mode: "release", test_only: false, repo, sha, tag, run_id: "42", run_attempt: "1",
    inner_request_id: "inner", outer_request_id: "outer", updater_key_sha256: digest,
    files: Object.fromEntries([...innerNames, nsis, msi].map((name) => [name, digest])) };
  const verify = (override) => verifyProvenance({ ...record, ...override }, "42", sha, version, { [nsis]: digest, [msi]: digest });
  verify({});
  for (const bad of [{ mode: "test" }, { mode: "dry-run" }, { test_only: true }, { repo: "fork" }, { run_id: "19" }, { sha: "tampered" },
    { outer_request_id: "" }, { files: { ...record.files, [msi]: sha256("other") } }]) assert.throws(() => verify(bad));
});

test("Windows ZIP extraction accepts only the exact three files and never writes a traversal entry", { skip: process.platform !== "win32" }, (t) => {
  const root = mkdtempSync(join(tmpdir(), "signed zip "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const fixture = `
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    foreach ($id in 'good','bad') {
      $zip = [IO.Compression.ZipFile]::Open((Join-Path $env:FIXTURE "$id.zip"), 'Create')
      $last = if ($id -eq 'good') { $env:MSI_NAME } else { '../escaped' }
      foreach ($name in 'provenance.json',$env:NSIS_NAME,$last) {
        $stream = $zip.CreateEntry($name).Open()
        $stream.WriteByte(1)
        $stream.Dispose()
      }
      $zip.Dispose()
    }`;
  const setup = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", fixture], {
    env: { SystemRoot: process.env.SystemRoot, FIXTURE: root, MSI_NAME: msi, NSIS_NAME: nsis }, windowsHide: true,
  });
  assert.equal(setup.status, 0, setup.stderr?.toString());
  const dest = mkdtempSync(join(root, "good"));
  unpack(join(root, "good.zip"), dest, version);
  assert.deepEqual(readdirSync(dest).sort(), [msi, nsis, "provenance.json"].sort());
  assert.throws(() => unpack(join(root, "bad.zip"), mkdtempSync(join(root, "bad")), version), /Unsafe/);
  assert.equal(existsSync(join(root, "escaped")), false);
});

test("only the signer receives the password and it signs MSI with the original semver, without a shell", () => {
  const localPath = fileURLToPath(import.meta.url), sentinel = randomBytes(20).toString("hex");
  const env = { TAURI_SIGNING_PRIVATE_KEY: localPath, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: sentinel };
  signFile(msi, version, env, (exe, args, opt) => {
    assert.equal(exe, process.execPath);
    assert.deepEqual(args.slice(1), ["signer", "sign", "--app-version", version, "-f", localPath, msi]);
    assert.equal(args.join(" ").includes(sentinel), false);
    assert.equal(opt.shell, false);
    assert.equal(opt.stdio, "ignore");
    assert.equal(opt.env.TAURI_SIGNING_PRIVATE_KEY, undefined);
    assert.equal(opt.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD, sentinel);
    return { status: 0 };
  });
});

test("Tauri minisign wrapper binds both the file bytes and the trusted version and filename", () => {
  const pair = generateKeyPairSync("ed25519");
  const id = randomBytes(8), bytes = Buffer.from("final signed installer");
  const pub = pair.publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  const b64 = (value) => Buffer.from(value).toString("base64");
  const key = b64("untrusted comment: fixture\n" + b64(Buffer.concat([Buffer.from("Ed"), id, pub])));
  const comment = "timestamp:123\tfile:" + msi + "\tversion:" + version;
  const sig = sign(null, createHash("blake2b512").update(bytes).digest(), pair.privateKey);
  const signed = b64(Buffer.concat([Buffer.from("ED"), id, sig]));
  const global = b64(sign(null, Buffer.concat([sig, Buffer.from(comment)]), pair.privateKey));
  const signature = b64(["untrusted comment: test", signed, "trusted comment: " + comment, global, ""].join("\n"));
  verifyUpdater(signature, key, version, msi, bytes);
  for (const value of ["", "invalid", b64("a\nb"), b64(Buffer.from(signature, "base64").toString().replace(global, b64(randomBytes(64))))]) {
    assert.throws(() => verifyUpdater(value, key, version, msi, bytes));
  }
  assert.throws(() => verifyUpdater(signature, key, version, nsis, bytes));
  assert.throws(() => verifyUpdater(signature, key, "1.2.3.4", msi, bytes));
  assert.throws(() => verifyUpdater(signature, key, version, msi, Buffer.from("changed")));
});

test("a tag lookup 404 cannot hide a same-tag draft on a later page", () => {
  const query = (path, options) => {
    if (path === "releases/tags/" + tag) {
      assert.deepEqual(options, { allow404: true });
      return null;
    }
    if (path === "releases?per_page=100&page=1") return Array(100).fill({ tag_name: "other", draft: true });
    assert.equal(path, "releases?per_page=100&page=2");
    return [{ tag_name: tag, draft: true, id: 4567 }];
  };
  assert.throws(() => assertTagAvailable(tag, query), /Draft already exists.*ID 4567/);
  assert.throws(() => assertTagAvailable(tag, () => ({ id: 123 })), /Release already exists.*ID 123/);
  assert.throws(() => assertTagAvailable(tag, () => null), /Cannot verify/);
  assertTagAvailable(tag, (path) => path.includes("/tags/") ? null : []);
});

test("draft receipt rejects missing, altered, unpublished upload state or wrong draft ID", () => {
  const names = [nsis, msi, nsis + ".sig", msi + ".sig", "latest.json", "SHA256SUMS.txt"];
  const expected = Object.fromEntries(names.map((name) => [name, digest]));
  const assets = names.map((name) => ({ name, state: "uploaded", digest: "sha256:" + digest }));
  const check = (overrides) => checkDraft({ id: 1, tag_name: tag, draft: true, assets, ...overrides }, "1", tag, expected);
  check({});
  for (const bad of [{ draft: false }, { id: 2 }, { tag_name: "other" }, { assets: assets.slice(1) },
    { assets: [{ ...assets[0], digest: "changed" }, ...assets.slice(1)] }]) assert.throws(() => check(bad));
});

test("beta synchronization never overwrites on network, permission, malformed JSON or newer version", () => {
  let writes = 0;
  const remote = { tag_name: "beta-channel", draft: false, prerelease: true, assets: [{ id: 4, name: "latest.json", state: "uploaded" }] };
  const fail = () => { throw new Error("HTTP 403"); };
  const sync = (query, download) => updateBeta(version, sha, "unused", query, download, () => { writes++; });
  assert.throws(() => sync(fail, fail), /403/);
  assert.throws(() => sync(() => remote, fail), /403/);
  for (const body of ["not json", "{}", '{"version":"bad"}']) assert.throws(() => sync(() => remote, () => Buffer.from(body)));
  sync(() => remote, () => Buffer.from('{"version":"2.0.0"}'));
  assert.equal(writes, 0);
});
