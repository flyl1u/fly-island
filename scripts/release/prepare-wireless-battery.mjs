import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const REPOSITORY = "https://github.com/ferloom/Wireless-Device-Battery-Monitor";
const REVISION = /^[a-f0-9]{40}$/;
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function runCommand(command, args, root) {
  const env = { ...process.env };
  if (command === "powershell.exe") delete env.PSModulePath;
  const result = spawnSync(command, args, { cwd: root, env, encoding: "utf8", stdio: command === "git" ? "pipe" : "inherit", windowsHide: true });
  if (result.error || result.status !== 0) throw new Error(`${command} failed while preparing Wireless Battery${result.stderr ? `: ${result.stderr.trim()}` : "."}`);
  return result.stdout ?? "";
}

function readVersion(value) {
  if (typeof value !== "string" || !VERSION.test(value)) throw new Error("Wireless Battery release versions must be stable X.Y.Z versions.");
  const parts = value.split(".").map(Number);
  if (!parts.every(Number.isSafeInteger)) throw new Error("Invalid Wireless Battery release version.");
  return parts;
}

function compareVersions(left, right) {
  const a = readVersion(left), b = readVersion(right);
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return Math.sign(a[i] - b[i]);
  return 0;
}

function nextVersion(version) {
  const parts = readVersion(version);
  parts[2] += 1;
  if (parts[2] > 9) { parts[2] = 0; parts[1] += 1; }
  if (parts[1] > 9) { parts[1] = 0; parts[0] += 1; }
  return parts.join(".");
}

function cargoVersion(text) {
  return text.match(/(?:^|\n)\[package\]\r?\n[\s\S]*?\bversion\s*=\s*"([^"]+)"/)?.[1];
}

function lockEntry(text) {
  const matches = [...text.matchAll(/\[\[package\]\]\r?\nname = "wireless-battery"\r?\nversion = "([^"]+)"/g)];
  if (matches.length !== 1) throw new Error("Expected exactly one Wireless Battery package in plugins/Cargo.lock.");
  return matches[0];
}

function checkCache(directory, commit) {
  const cache = join(directory, "target/upstream");
  if (readFileSync(join(cache, "active.txt"), "utf8").trim() !== commit) throw new Error("The active reader differs from upstream-release.json.");
  const version = join(cache, "versions", commit);
  const metadata = JSON.parse(readFileSync(join(version, "upstream.json"), "utf8"));
  const bytes = readFileSync(join(version, "batteryhub-json.exe"));
  if (metadata.repository !== REPOSITORY || metadata.commit !== commit || !bytes.length || createHash("sha256").update(bytes).digest("hex") !== metadata.sha256) {
    throw new Error("Wireless Battery reader integrity check failed.");
  }
  for (const name of ["source.zip", "LICENSE"]) if (!readFileSync(join(version, name)).length) throw new Error(`Missing upstream ${name}.`);
}

/** Prepare the recorded reader by default. Following upstream HEAD is an explicit maintenance action. */
export function prepareWirelessBattery({ root = ROOT, checkOnly = false, refresh = false, run = runCommand } = {}) {
  const directory = join(root, "plugins/wireless-battery");
  const recordPath = join(directory, "upstream-release.json");
  const record = JSON.parse(readFileSync(recordPath, "utf8"));
  if (record.repository !== REPOSITORY || !REVISION.test(record.commit)) throw new Error("Invalid Wireless Battery upstream release record.");
  const manifestPath = join(directory, "fly-island-plugin.json");
  const cargoPath = join(directory, "Cargo.toml");
  const lockPath = join(root, "plugins/Cargo.lock");
  const manifestText = readFileSync(manifestPath, "utf8");
  const manifest = JSON.parse(manifestText);
  const cargo = readFileSync(cargoPath, "utf8");
  const lock = readFileSync(lockPath, "utf8");
  const entry = lockEntry(lock);
  if (manifest.id !== "wireless-battery" || cargoVersion(cargo) !== manifest.version || entry[1] !== manifest.version) throw new Error("Wireless Battery manifest, Cargo.toml and Cargo.lock versions must agree.");
  const comparison = compareVersions(manifest.version, record.pluginVersion);
  if (comparison < 0) throw new Error("Wireless Battery version cannot be lower than its upstream release record.");
  if (checkOnly) {
    if (comparison !== 0) throw new Error("Run pnpm release:prepare to record the plugin version before building.");
    checkCache(directory, record.commit);
    return { changed: false, commit: record.commit, version: manifest.version };
  }

  if (!refresh && comparison !== 0) throw new Error("Run pnpm release:prepare --refresh to record the plugin version before building.");
  let commit = record.commit;
  if (refresh) {
    const remote = run("git", ["ls-remote", `${REPOSITORY}.git`, "HEAD"], root).trim();
    if (!/^[a-f0-9]{40}\s+HEAD$/.test(remote)) throw new Error("Could not resolve the upstream default branch HEAD.");
    commit = remote.split(/\s+/)[0];
  }
  try { checkCache(directory, commit); }
  catch {
    run("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", join(directory, "Update-Upstream.ps1"), "-Destination", join(directory, "target/upstream"), "-Revision", commit], root);
    checkCache(directory, commit);
  }
  const changedUpstream = commit !== record.commit;
  const version = changedUpstream && comparison === 0 ? nextVersion(manifest.version) : manifest.version;
  const changed = changedUpstream || comparison !== 0;
  if (changed) {
    // Write versions only after the exact reader and corresponding source have been built successfully.
    if (version !== manifest.version) {
      writeFileSync(manifestPath, manifestText.replace(/("version"\s*:\s*")[^"]+("|$)/, `$1${version}$2`));
      writeFileSync(cargoPath, cargo.replace(/(\bversion\s*=\s*")[^"]+"/, `$1${version}"`));
      writeFileSync(lockPath, lock.replace(entry[0], entry[0].replace(`version = "${entry[1]}"`, `version = "${version}"`)));
    }
    writeFileSync(recordPath, `${JSON.stringify({ repository: REPOSITORY, commit, pluginVersion: version }, null, 2)}\n`);
  }
  return { changed, commit, version };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    const args = process.argv.slice(2);
    if (args.some((arg) => !["--check", "--refresh"].includes(arg)) || args.length > 1) throw new Error("Usage: pnpm release:prepare [--check | --refresh]");
    const result = prepareWirelessBattery({ checkOnly: args.includes("--check"), refresh: args.includes("--refresh") });
    console.log(`Wireless Battery ${result.version}: ${result.commit}`);
    if (result.changed) {
      console.log("Prepared new reader/version. Validate and commit the plugin manifest, Cargo.toml, plugins/Cargo.lock and upstream-release.json, then run release again. Nothing was uploaded.");
    }
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
