// The only inputs accepted here are IDs. The repository, workflow, tag and filenames are derived.
import { spawnSync } from "node:child_process";
import { createHash, verify } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { BETA_CHANNEL_TAG, isPrerelease, shouldUpdateBetaManifest } from "./channel.mjs";
import { msiVersion } from "./msi-version.mjs";
import { checkReleaseGate } from "./release-gate.mjs";
import { loadSigningEnvironment } from "./release-signing.mjs";
import {
  api, fileHash, gh, installers, readVersion, releaseArtifact, repo, requireValue, sha256,
  unpack, verifyArchive, verifyProvenance, verifySource,
} from "./release-origin.mjs";

const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const release = (...args) => gh(["release", ...args, "--repo", repo]);
const hashes = (paths) => Object.fromEntries(paths.map((path) => [basename(path), fileHash(path)]));
const shaOf = (bytes) => "sha256:" + sha256(bytes);
const assetBytes = (id) => gh(["api", "repos/" + repo + "/releases/assets/" + id, "-H", "Accept: application/octet-stream"], { binary: true });

function download(root, id, version, sha) {
  const artifact = releaseArtifact(id, version, sha);
  const zip = gh(["api", "repos/" + repo + "/actions/artifacts/" + artifact.id + "/zip"], { binary: true });
  verifyArchive(zip, artifact.digest);
  const archive = join(root, "release.zip");
  const dest = join(root, "signed");
  writeFileSync(archive, zip);
  mkdirSync(dest);
  unpack(archive, dest, version);
  const names = installers(readdirSync(dest), version);
  const paths = names.map((name) => join(dest, name));
  const record = json(join(dest, "provenance.json"));
  verifyProvenance(record, id, sha, version, hashes(paths));
  for (const path of paths) {
    const result = spawnSync("powershell.exe", [
      "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File",
      "scripts/release/verify-authenticode.ps1", "-Mode", "release", "-Path", path,
    ], { stdio: "inherit", windowsHide: true, env: { ...process.env, APP_VERSION: version, MSI_VERSION: msiVersion(version) ?? "" } });
    requireValue(result.status === 0, "Windows signature or version rejected");
  }
  return { paths, keyHash: record.updater_key_sha256, archiveHash: sha256(zip) };
}

function base64(text, size) {
  const bytes = Buffer.from(text, "base64");
  requireValue(bytes.length && bytes.toString("base64") === text && (!size || bytes.length === size), "Invalid minisign encoding");
  return bytes;
}

// Tauri wraps the four-line minisign text in base64. Both the payload and the trusted comment are signed.
export function verifyUpdater(signature, publicKey, version, name, bytes) {
  const lines = base64(signature.trim()).toString().trimEnd().split(/\r?\n/);
  requireValue(lines.length === 4 && lines[0].startsWith("untrusted comment: ") &&
    /^trusted comment: timestamp:\d+\t/.test(lines[2]) &&
    lines[2].split("\t").slice(1).join("\t") === "file:" + name + "\tversion:" + version, "Unexpected signed filename or version");
  const sig = base64(lines[1], 74);
  const global = base64(lines[3], 64);
  const key = base64(base64(publicKey.trim()).toString().trim().split(/\r?\n/)[1] ?? "", 42);
  requireValue(key.subarray(0, 2).toString() === "Ed" && sig.subarray(0, 2).toString() === "ED" &&
    sig.subarray(2, 10).equals(key.subarray(2, 10)), "Wrong minisign key or algorithm");
  const ed = { key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), key.subarray(10)]), format: "der", type: "spki" };
  const digest = createHash("blake2b512").update(bytes).digest();
  const comment = Buffer.from(lines[2].slice("trusted comment: ".length));
  requireValue(verify(null, digest, ed, sig.subarray(10)) &&
    verify(null, Buffer.concat([sig.subarray(10), comment]), ed, global), "Invalid updater signature");
}

export function signFile(path, version, env, spawn = spawnSync) {
  const keyPath = env.TAURI_SIGNING_PRIVATE_KEY;
  requireValue(isAbsolute(keyPath ?? "") && existsSync(keyPath) && typeof env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD === "string",
    "Expected a local key file and password from the Windows signing configuration");
  const child = {};
  for (const name of ["SystemRoot", "WINDIR", "PATH", "TEMP", "TMP", "USERPROFILE", "LOCALAPPDATA"]) {
    if (process.env[name]) child[name] = process.env[name];
  }
  child.TAURI_SIGNING_PRIVATE_KEY_PASSWORD = env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD;
  const result = spawn(process.execPath, [
    resolve("node_modules/@tauri-apps/cli/tauri.js"), "signer", "sign", "--app-version", version, "-f", keyPath, path,
  ], { windowsHide: true, shell: false, stdio: "ignore", env: child });
  requireValue(result.status === 0, "Updater signing failed");
}

function prepareAssets(root, input, version, notes) {
  const signed = input.paths.map((path, i) => {
    const dir = join(root, "release", "bundle", i ? "msi" : "nsis");
    mkdirSync(dir, { recursive: true });
    const copy = join(dir, basename(path));
    copyFileSync(path, copy);
    return copy;
  });
  // Do not call the DPAPI loader before provenance and both Windows signatures have passed.
  requireValue(!process.env.TAURI_SIGNING_PRIVATE_KEY && !process.env.TAURI_UPDATER_PUBKEY,
    "Use the local Windows signing configuration, without CI key overrides");
  const env = loadSigningEnvironment();
  const pub = env.TAURI_UPDATER_PUBKEY?.trim();
  const pin = process.env.TAURI_UPDATER_PUBKEY_SHA256;
  requireValue(pub && sha256(pub) === input.keyHash && (!pin || pin.toLowerCase() === input.keyHash), "Unexpected updater key");
  for (const [i, path] of signed.entries()) {
    const before = fileHash(input.paths[i]);
    requireValue(fileHash(path) === before, "Staging copy changed");
    signFile(path, version, env);
    verifyUpdater(readFileSync(path + ".sig", "utf8"), pub, version, basename(path), readFileSync(path));
    requireValue(fileHash(path) === before, "Installer changed while signing");
  }
  const result = spawnSync(process.execPath, ["scripts/release/make-latest-json.mjs", "--notes-file", notes],
    { windowsHide: true, stdio: "inherit", env: { ...process.env, CARGO_TARGET_DIR: root } });
  requireValue(result.status === 0, "Manifest generation failed");
  const sums = join(root, "SHA256SUMS.txt");
  writeFileSync(sums, signed.map((file) => fileHash(file) + "  " + basename(file) + "\n").join(""));
  return [...signed, ...signed.map((path) => path + ".sig"), join(root, "release/bundle/nsis/latest.json"), sums];
}

export function assertTagAvailable(tag, query = api) {
  const release = query("releases/tags/" + tag, { allow404: true });
  requireValue(release === null, "Release already exists for " + tag + " (ID " + release?.id + ")");
  // GitHub's tag endpoint can return 404 for a draft visible to the authenticated maintainer.
  for (let page = 1; ; page++) {
    const entries = query("releases?per_page=100&page=" + page);
    requireValue(Array.isArray(entries), "Cannot verify existing drafts");
    const existing = entries.find((entry) => entry.tag_name === tag);
    if (existing) throw new Error((existing.draft ? "Draft" : "Release") + " already exists for " + tag + " (ID " + existing.id + ")");
    if (entries.length < 100) return;
  }
}

export function checkDraft(remote, id, tag, expected) {
  requireValue(String(remote.id) === id && remote.draft === true && remote.tag_name === tag &&
    remote.assets.length === 6 && Object.keys(expected).length === 6, "Unexpected draft or asset count");
  for (const [name, hash] of Object.entries(expected)) {
    const asset = remote.assets.find((entry) => entry.name === name);
    requireValue(asset?.state === "uploaded" && asset.digest === "sha256:" + hash, "Draft asset mismatch: " + name);
  }
}

export function updateBeta(version, revision, manifest, query = api, downloadAsset = assetBytes, command = release) {
  const path = "releases/tags/" + BETA_CHANNEL_TAG;
  let beta = query(path, { allow404: true });
  if (beta === null) {
    command("create", BETA_CHANNEL_TAG, "--target", revision, "--prerelease", "--latest=false",
      "--title", BETA_CHANNEL_TAG, "--notes", "Beta update manifest. Do not delete.");
    beta = query(path);
  }
  requireValue(beta.tag_name === BETA_CHANNEL_TAG && !beta.draft && beta.prerelease, "Unexpected beta release");
  const current = beta.assets.find((asset) => asset.name === "latest.json");
  if (current) {
    const bytes = downloadAsset(current.id);
    requireValue(current.state === "uploaded" && (!current.digest || current.digest === shaOf(bytes)), "Bad beta asset");
    const old = JSON.parse(bytes.toString()).version;
    requireValue(typeof old === "string" && old, "Malformed beta manifest");
    if (!shouldUpdateBetaManifest(version, old)) return;
  }
  command("upload", BETA_CHANNEL_TAG, manifest, ...(current ? ["--clobber"] : []));
  const uploaded = query(path).assets.find((asset) => asset.name === "latest.json");
  requireValue(uploaded?.state === "uploaded" && uploaded.digest === "sha256:" + fileHash(manifest), "Check beta-channel manually");
}

function main() {
  const { values } = parseArgs({ options: {
    "from-run": { type: "string" }, "draft-only": { type: "boolean" }, "publish-draft": { type: "string" },
  } });
  const run = values["from-run"], publish = values["publish-draft"];
  requireValue(/^[1-9]\d*$/.test(run) && (publish === undefined ? values["draft-only"] : !values["draft-only"] && /^[1-9]\d*$/.test(publish)),
    "Usage: pnpm release:signed --from-run <id> (--draft-only | --publish-draft <release-id>)");
  const version = readVersion(), tag = "v" + version, notes = "docs/releases/" + tag + ".md";
  const sha = checkReleaseGate();
  verifySource(version, sha);
  const gate = () => verifySource(version, checkReleaseGate({ expectedRevision: sha }));
  const root = mkdtempSync(join(tmpdir(), "fly-island-signed-"));
  const receipts = join(homedir(), ".tauri", "fly-island", "release-receipts");
  const receipt = (id) => join(receipts, run + "-" + id + ".json");
  const pre = isPrerelease(version);
  try {
    if (!publish) assertTagAvailable(tag);
    const input = download(root, run, version, sha);
    if (!publish) {
      const paths = prepareAssets(root, input, version, notes);
      const assets = hashes(paths);
      gate();
      assertTagAvailable(tag);
      release("create", tag, "--verify-tag", "--draft", "--title", tag, "--notes-file", notes, ...(pre ? ["--prerelease"] : []), ...paths);
      const id = release("view", tag, "--json", "databaseId", "--jq", ".databaseId");
      requireValue(/^[1-9]\d*$/.test(id), "Missing draft ID");
      checkDraft(api("releases/" + id), id, tag, assets);
      mkdirSync(receipts, { recursive: true });
      writeFileSync(receipt(id), JSON.stringify({ sha, tag, run, id, archive: input.archiveHash, assets }), { flag: "wx" });
      console.log("Verified draft " + id + ". To publish: pnpm release:signed --publish-draft " + id + " --from-run " + run);
      return;
    }
    // Signatures and pub_date vary between invocations. Bind review to the six original bytes, never regenerate.
    const saved = json(receipt(publish));
    requireValue(saved.sha === sha && saved.tag === tag && saved.run === run && saved.id === publish &&
      saved.archive === input.archiveHash && input.paths.every((file) => saved.assets[basename(file)] === fileHash(file)),
    "Draft receipt does not match this run");
    const draft = api("releases/" + publish);
    checkDraft(draft, publish, tag, saved.assets);
    const manifest = join(root, "latest.json");
    const bytes = assetBytes(draft.assets.find((asset) => asset.name === "latest.json").id);
    requireValue(sha256(bytes) === saved.assets["latest.json"] && JSON.parse(bytes.toString()).version === version, "Invalid draft manifest");
    writeFileSync(manifest, bytes);
    gate();
    checkDraft(api("releases/" + publish), publish, tag, saved.assets);
    requireValue(release("view", tag, "--json", "databaseId", "--jq", ".databaseId") === publish, "Draft ID changed");
    release("edit", tag, "--draft=false", ...(pre ? ["--prerelease", "--latest=false"] : ["--prerelease=false", "--latest"]));
    console.log("Published " + tag + ". Synchronizing beta-channel.");
    updateBeta(version, sha, manifest);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
