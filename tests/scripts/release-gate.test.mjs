import assert from "node:assert/strict";
import test from "node:test";
import { checkReleaseGate } from "../../scripts/release/release-gate.mjs";

const sha = "a".repeat(40);
const otherSha = "b".repeat(40);
const successfulCheck = { name: "check", head_sha: sha, status: "completed", conclusion: "success", app: { slug: "github-actions" } };
const fetch = ["git", "fetch", "--no-tags", "origin", "+refs/heads/main:refs/remotes/origin/main"];
const branch = ["git", "branch", "--show-current"];
const status = ["git", "status", "--porcelain", "--untracked-files=all"];

function fixture({ currentBranch = "main", dirty = "", head = sha, upstream = sha, pages = [{ check_runs: [successfulCheck] }],
  response = JSON.stringify(pages), fetchError, ghError } = {}) {
  const calls = [], logs = [], warnings = [];
  const run = (command, args) => {
    calls.push([command, ...args]);
    if (command === "git") {
      if (args[0] === "branch") return `${currentBranch}\n`;
      if (args[0] === "status") return dirty;
      if (args[0] === "fetch") {
        if (fetchError) throw new Error(fetchError);
        return "";
      }
      if (args[0] === "rev-parse") return `${args.at(-1) === "HEAD" ? head : upstream}\n`;
    }
    if (command === "gh") {
      assert.deepEqual(args, ["api", `repos/flyl1u/fly-island/commits/${head}/check-runs?check_name=check&filter=latest&per_page=100`,
        "--hostname", "github.com", "--paginate", "--slurp"]);
      if (ghError) throw new Error(ghError);
      return response;
    }
    throw new Error(`Unexpected command ${command} ${args.join(" ")}`);
  };
  const verify = (options = {}) => checkReleaseGate({ run, log: (line) => logs.push(line), warn: (line) => warnings.push(line), ...options });
  return { calls, logs, warnings, verify };
}

test("a clean main that matches freshly fetched origin/main and has a successful check passes", () => {
  const { verify, calls, logs, warnings } = fixture();
  assert.equal(verify(), sha);
  assert.deepEqual(calls.slice(0, 5), [branch, status, fetch,
    ["git", "rev-parse", "--verify", "HEAD"], ["git", "rev-parse", "--verify", "refs/remotes/origin/main"]]);
  assert.equal(calls.length, 6);
  assert.match(logs[0], /CI check 已通过/);
  assert.deepEqual(warnings, []);
});

test("feature branches and detached HEAD are rejected before fetch or CI", () => {
  for (const currentBranch of ["feature", ""]) {
    const { verify, calls } = fixture({ currentBranch });
    assert.throws(() => verify(), /发版必须在 main 分支/);
    assert.deepEqual(calls, [branch]);
  }
});

test("both tracked changes and untracked files block the release", () => {
  for (const dirty of [" M package.json\n", "?? notes.md\n"]) {
    const { verify, calls } = fixture({ dirty });
    assert.throws(() => verify(), /工作区不干净/);
    assert.deepEqual(calls, [branch, status]);
  }
});

test("behind, ahead or diverged HEAD fails before querying CI", () => {
  for (const refs of [{ head: sha, upstream: otherSha }, { head: otherSha, upstream: sha }]) {
    const { verify, calls } = fixture(refs);
    assert.throws(() => verify(), /本地 HEAD 与最新 origin\/main 不一致（不允许落后、领先或分叉）/);
    assert.deepEqual(calls[2], fetch);
    assert.equal(calls.some(([command]) => command === "gh"), false);
  }
});

test("fetch failure cannot fall back to a potentially stale origin/main", () => {
  const { verify, calls } = fixture({ fetchError: "network unavailable" });
  assert.throws(() => verify(), /git fetch origin 失败.*network unavailable/);
  assert.deepEqual(calls, [branch, status, fetch]);
});

test("missing, queued and in-progress check runs must wait for CI", () => {
  for (const checks of [[], ...["queued", "in_progress", "waiting"].map((status) => [{ ...successfulCheck, status, conclusion: null }])]) {
    const { verify } = fixture({ pages: [{ check_runs: checks }] });
    assert.throws(() => verify(), /CI 还没跑完/);
  }
});

test("only completed success is accepted, not other conclusions", () => {
  for (const conclusion of ["failure", "cancelled", "timed_out", "skipped", "neutral", "action_required", null]) {
    const { verify } = fixture({ pages: [{ check_runs: [{ ...successfulCheck, conclusion }] }] });
    assert.throws(() => verify(), /CI 没通过/);
  }
});

test("a check for a different commit, job or app cannot satisfy the gate", () => {
  const wrongChecks = [{ ...successfulCheck, head_sha: otherSha }, { ...successfulCheck, name: "build" },
    { ...successfulCheck, app: { slug: "another-app" } }];
  assert.throws(() => fixture({ pages: [{ check_runs: wrongChecks }] }).verify(), /CI 还没跑完/);
});

test("a successful check cannot hide a conflicting latest check on another page", () => {
  for (const [status, conclusion, message] of [["queued", null, /CI 还没跑完/], ["completed", "failure", /CI 没通过/]]) {
    const pages = [{ check_runs: [successfulCheck] }, { check_runs: [{ ...successfulCheck, status, conclusion }] }];
    assert.throws(() => fixture({ pages }).verify(), message);
  }
});

test("gh errors and invalid API data fail closed", () => {
  assert.throws(() => fixture({ ghError: "not authenticated" }).verify(), /无法查询 GitHub CI.*not authenticated/);
  for (const response of ["invalid json", "{}", "[]", "[{}]", '[{"check_runs":null}]']) {
    assert.throws(() => fixture({ response }).verify(), /无法确认 CI 结果/);
  }
});

test("--skip-ci-gate warns and bypasses CI only, never branch, cleanliness or synchronization", () => {
  const { verify, calls, warnings, logs } = fixture({ ghError: "would fail if called" });
  assert.equal(verify({ skipCiGate: true }), sha);
  assert.equal(calls.some(([command]) => command === "gh"), false);
  assert.match(warnings[0], /警告.*--skip-ci-gate/);
  assert.match(logs[0], /CI 已跳过/);
  for (const [input, message] of [[{ currentBranch: "feature" }, /必须在 main/], [{ dirty: "?? file" }, /工作区不干净/],
    [{ head: otherSha }, /origin\/main 不一致/], [{ fetchError: "offline" }, /git fetch origin 失败/]]) {
    assert.throws(() => fixture(input).verify({ skipCiGate: true }), message);
  }
});

test("the post-build check refuses to publish artifacts from a different verified revision", () => {
  const { verify, calls } = fixture();
  assert.throws(() => verify({ expectedRevision: otherSha }), /构建期间 main 的提交已变更/);
  assert.equal(calls.some(([command]) => command === "gh"), false);
});
