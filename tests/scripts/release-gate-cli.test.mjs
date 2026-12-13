import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const scripts = fileURLToPath(new URL("../../scripts/release", import.meta.url));
const stub = new URL("./fixtures/release-gate-ci-stub.mjs", import.meta.url).href;
const entries = ["release.mjs", "release-plugins.mjs"];

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "fly-island-release-gate-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const origin = join(root, "origin.git"), source = join(root, "source"), local = join(root, "local");
  // Do not use the operator's Git hooks, signing setup or GitHub account.
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(root, "gitconfig"),
    FLY_ISLAND_SIGNING_CONFIG: join(root, "invalid-signing-config.json") };
  for (const key of ["CARGO_TARGET_DIR", "TAURI_SIGNING_PRIVATE_KEY", "TAURI_UPDATER_PUBKEY", "TAURI_SIGNING_PRIVATE_KEY_PASSWORD"]) delete env[key];
  writeFileSync(env.FLY_ISLAND_SIGNING_CONFIG, "invalid JSON: preflight must not load signing credentials");
  const git = (args, cwd = root) => {
    const result = spawnSync("git", args, { cwd, env, encoding: "utf8", windowsHide: true });
    assert.equal(result.status, 0, `${args.join(" ")}: ${result.stderr || result.error}`);
    return result.stdout.trim();
  };
  git(["init", "--bare", "--initial-branch=main", origin]);
  git(["init", "--initial-branch=main", source]);
  cpSync(scripts, join(source, "scripts/release"), { recursive: true });
  git(["config", "user.name", "Release gate fixture"], source);
  git(["config", "user.email", "release-gate@example.invalid"], source);
  git(["config", "commit.gpgsign", "false"], source);
  git(["add", "scripts"], source);
  git(["commit", "-m", "Release script fixture"], source);
  git(["remote", "add", "origin", origin], source);
  git(["push", "origin", "main"], source);
  git(["clone", "--branch", "main", origin, local]);
  const oldRevision = git(["rev-parse", "HEAD"], local);
  git(["commit", "--allow-empty", "-m", "Advance fixture origin/main"], source);
  git(["push", "origin", "main"], source);
  const revision = git(["rev-parse", "HEAD"], source);
  const run = (entry, scenario, ...args) => spawnSync(process.execPath, ["--import", stub, join(local, "scripts/release", entry), ...args], {
    cwd: local, env: { ...env, RELEASE_GATE_TEST_CI: scenario }, encoding: "utf8", windowsHide: true,
  });
  return { local, git, run, oldRevision, revision };
}

test("both release CLI entry points preflight a freshly fetched main and do not build or upload in --check-only", (t) => {
  const { local, git, run, oldRevision, revision } = fixture(t);
  assert.equal(git(["rev-parse", "origin/main"], local), oldRevision);
  for (const entry of entries) {
    const result = run(entry, "must-not-query", "--check-only");
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /本地 HEAD 与最新 origin\/main 不一致/);
    assert.ok(result.stderr.includes(oldRevision) && result.stderr.includes(revision));
    t.diagnostic(`${entry} --check-only（本地模拟落后 origin/main，退出码 ${result.status}）:\n${result.stderr.trim()}`);
  }
  assert.equal(git(["rev-parse", "origin/main"], local), revision);
  assert.equal(git(["rev-parse", "HEAD"], local), oldRevision);
  git(["merge", "--ff-only", "origin/main"], local);
  for (const entry of entries) {
    const pending = run(entry, "pending", "--check-only");
    assert.equal(pending.status, 1, pending.stderr);
    assert.match(pending.stderr, /CI 还没跑完.*in_progress/);
    t.diagnostic(`${entry} --check-only（模拟 CI 运行中，退出码 ${pending.status}）:\n${pending.stderr.trim()}`);

    const noUpload = run(entry, "pending", "--no-upload");
    assert.equal(noUpload.status, 1, noUpload.stderr);
    assert.match(noUpload.stderr, /CI 还没跑完/);

    const ready = run(entry, "success", "--check-only");
    assert.equal(ready.status, 0, ready.stderr);
    assert.match(ready.stdout, /CI check 已通过/);
    assert.match(ready.stdout, /仅检查发版门槛，未构建、签名或上传/);

    const bypassed = run(entry, "must-not-query", "--check-only", "--skip-ci-gate");
    assert.equal(bypassed.status, 0, bypassed.stderr);
    assert.match(bypassed.stderr, /警告.*--skip-ci-gate/);
    assert.match(bypassed.stdout, /CI 已跳过/);
  }
  assert.equal(git(["status", "--porcelain"], local), "");
  assert.equal(git(["rev-parse", "HEAD"], local), revision);
  assert.equal(git(["tag", "--list"], local), "");
});
