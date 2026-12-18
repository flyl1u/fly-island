import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { msiNames, msiVersion } from "./msi-version.mjs";

export const repo = "flyl1u/fly-island";
export const artifactName = "fly-island-signed-windows-x64";
export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const fileHash = (file) => sha256(readFileSync(file));
export const innerNames = ["nsis/fly-island.exe", "msi/fly-island.exe", "nsis/uninstall.exe"];

export function requireValue(value, message) {
  if (!value) throw new Error(message);
}

export function readVersion() {
  const { version } = JSON.parse(readFileSync("package.json", "utf8"));
  const tauri = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
  const cargo = readFileSync("src-tauri/Cargo.toml", "utf8").match(/^version\s*=\s*"([^"]+)"/m)?.[1];
  const lock = readFileSync("src-tauri/Cargo.lock", "utf8").match(/^name = "fly-island"\r?\nversion = "([^"]+)"/m)?.[1];
  requireValue(version && [tauri.version, cargo, lock].every((v) => v === version), "Release versions disagree");
  msiVersion(version);
  return version;
}

export function gh(args, { allow404 = false, binary = false } = {}) {
  const result = spawnSync("gh", args, { windowsHide: true, maxBuffer: 512 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    if (allow404 && /\bHTTP 404\b/.test(result.stderr.toString())) return null;
    throw new Error("GitHub command failed (" + args.slice(0, 2).join(" ") + "). Check authentication and network.");
  }
  return binary ? result.stdout : result.stdout.toString().trim();
}

export function api(path, options) {
  const result = gh(["api", "repos/" + repo + "/" + path, "--hostname", "github.com"], options);
  return result === null ? null : JSON.parse(result);
}

export function verifySource(version, sha, query = api) {
  const tag = "v" + version;
  requireValue(/^[a-f0-9]{40}$/.test(sha) && existsSync("docs/releases/" + tag + ".md"), "Missing release commit or notes");
  let object = query("git/ref/tags/" + tag).object;
  for (let i = 0; object.type === "tag" && i < 5; i++) object = query("git/tags/" + object.sha).object;
  requireValue(object.type === "commit" && object.sha === sha && query("git/ref/heads/main").object.sha === sha,
    "Tag, release commit and current main must match");
  const [run] = query("actions/workflows/ci.yml/runs?branch=main&event=push&per_page=1&head_sha=" + sha).workflow_runs;
  requireValue(run?.path === ".github/workflows/ci.yml" && run.head_branch === "main" && run.event === "push" &&
    run.head_sha === sha && run.status === "completed" && run.conclusion === "success", "Missing successful main push CI");
  const checks = query("actions/runs/" + run.id + "/jobs?filter=latest&per_page=100").jobs.filter((job) => job.name === "check");
  requireValue(checks.length === 1 && checks[0].status === "completed" && checks[0].conclusion === "success" &&
    checks[0].head_sha === sha, "Missing successful check job");
}

export function releaseArtifact(id, version, sha, query = api) {
  requireValue(/^[1-9]\d*$/.test(id), "Invalid run ID");
  const run = query("actions/runs/" + id);
  requireValue(String(run.id) === id && run.repository?.full_name === repo && run.head_repository?.full_name === repo &&
    run.path === ".github/workflows/release.yml" && run.event === "workflow_dispatch" && run.head_branch === "v" + version &&
    run.status === "completed" && run.conclusion === "success" && run.head_sha === sha && run.run_attempt === 1,
  "Wrong repository, workflow, tag, attempt, SHA or run result");
  const list = query("actions/runs/" + id + "/artifacts?per_page=100");
  const matches = list.artifacts.filter((item) => item.name === artifactName);
  requireValue(list.total_count === list.artifacts.length && matches.length === 1 && !matches[0].expired &&
    Number.isSafeInteger(matches[0].id), "Missing or ambiguous official release artifact");
  return matches[0];
}

export function verifyArchive(bytes, digest) {
  requireValue(bytes.length > 0 && (digest == null || digest === "sha256:" + sha256(bytes)), "GitHub ZIP digest mismatch");
}

export function installers(names, version) {
  const nsis = "fly-island_" + version + "_x64-setup.exe";
  const msis = msiNames(version).map((suffix) => "fly-island" + suffix).filter((name) => names.includes(name));
  requireValue(names.length === 3 && names.includes("provenance.json") && names.includes(nsis) && msis.length === 1,
    "Unsafe or unexpected artifact entries");
  return [nsis, msis[0]];
}

export function verifyProvenance(record, id, sha, version, files) {
  requireValue(record.repo === repo && record.mode === "release" && record.test_only === false && record.tag === "v" + version && record.sha === sha &&
    String(record.run_id) === id && String(record.run_attempt) === "1" &&
    [record.inner_request_id, record.outer_request_id].every((v) => typeof v === "string" && v.trim()) &&
    record.inner_request_id !== record.outer_request_id, "Unverified release provenance");
  const names = [...innerNames, ...Object.keys(files)];
  requireValue(/^[a-f0-9]{64}$/.test(record.updater_key_sha256) && Object.keys(record.files).length === names.length &&
    names.every((name) => /^[a-f0-9]{64}$/.test(record.files[name])) &&
    Object.entries(files).every(([name, hash]) => hash === record.files[name]), "Provenance digest mismatch");
}

// Never use archive-controlled paths for extraction. ZipFile handles ZIP64 from upload-artifact.
export function unpack(archive, dest, version) {
  const command = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead($env:ARCHIVE)
try {
    $allowed = $env:ALLOWED | ConvertFrom-Json
    if ($zip.Entries.Count -ne 3) { throw 'Wrong file count' }
    foreach ($entry in $zip.Entries) {
        $name = $entry.FullName
        if ($name -cnotin $allowed -or $entry.Length -le 0 -or $entry.Length -gt 256MB) { throw 'Invalid ZIP member' }
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $env:OUT_DIR $name), $false)
    }
} finally { $zip.Dispose() }
`;
  const allowed = ["provenance.json", "fly-island_" + version + "_x64-setup.exe", ...msiNames(version).map((s) => "fly-island" + s)];
  const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], {
    windowsHide: true, env: { ...process.env, ARCHIVE: archive, OUT_DIR: dest, ALLOWED: JSON.stringify(allowed) },
  });
  requireValue(result.status === 0, "Unsafe or corrupt release archive");
}

if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const version = readVersion();
  const env = process.env;
  if (env.MODE !== "dry-run") {
    requireValue(["test", "release"].includes(env.MODE) && env.GITHUB_REPOSITORY === repo &&
      env.GITHUB_REF_TYPE === "tag" && env.GITHUB_REF_NAME === "v" + version && env.GITHUB_RUN_ATTEMPT === "1",
    "Select the protected version tag on a new workflow run");
    verifySource(version, env.GITHUB_SHA);
  }
  appendFileSync(env.GITHUB_OUTPUT, "version=" + version + "\nmsi_version=" + (msiVersion(version) ?? "") + "\n");
}
