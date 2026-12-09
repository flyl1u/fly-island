import { spawnSync } from "node:child_process";

const REPO = "flyl1u/fly-island";

function runCommand(command, args, cwd) {
  const result = spawnSync(command, args, {
    cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.trim() || `退出码 ${result.status}`);
  return result.stdout;
}

function commandOutput(run, cwd, command, args, failure) {
  try {
    return run(command, args, cwd).trim();
  } catch (error) {
    throw new Error(`${failure}：${error.message}`);
  }
}

export function assertCleanWorktree({ cwd = process.cwd(), run = runCommand } = {}) {
  const dirty = commandOutput(run, cwd, "git", ["status", "--porcelain", "--untracked-files=all"], "无法检查工作区状态");
  if (dirty) throw new Error(`工作区不干净（有未提交改动或未跟踪文件）：\n${dirty}\n请先提交或处理这些改动。`);
}

function describeCheck({ status, conclusion, details_url: url }) {
  return `${status}${conclusion ? `/${conclusion}` : ""}${url ? ` (${url})` : ""}`;
}

function assertCiPassed(run, cwd, revision) {
  const endpoint = `repos/${REPO}/commits/${revision}/check-runs?check_name=check&filter=latest&per_page=100`;
  const raw = commandOutput(run, cwd, "gh", ["api", endpoint, "--hostname", "github.com", "--paginate", "--slurp"],
    "无法查询 GitHub CI，请确认 gh 已登录且网络正常");
  let pages;
  try {
    pages = JSON.parse(raw);
    if (!Array.isArray(pages) || !pages.length || pages.some((page) => !Array.isArray(page?.check_runs))) {
      throw new Error("missing check_runs");
    }
  } catch {
    throw new Error("无法确认 CI 结果：GitHub 返回了无法识别的检查数据。");
  }

  // A success from another commit, check name or app must not satisfy this gate.
  const checks = pages.flatMap((page) => page.check_runs).filter((check) =>
    check?.name === "check" && check.head_sha === revision && check.app?.slug === "github-actions");
  const failed = checks.find((check) => check.status === "completed" && check.conclusion !== "success");
  if (failed) throw new Error(`CI 没通过：提交 ${revision} 的 check 为 ${describeCheck(failed)}。`);
  const pending = checks.find((check) => check.status !== "completed");
  if (!checks.length || pending) {
    throw new Error(`CI 还没跑完：提交 ${revision} ${pending ? `的 check 为 ${describeCheck(pending)}` : "尚未找到 check 检查"}。请等待 CI 通过后再发版。`);
  }
}

export function checkReleaseGate({
  cwd = process.cwd(), run = runCommand, skipCiGate = false, expectedRevision,
  log = console.log, warn = console.warn,
} = {}) {
  if (skipCiGate) warn("⚠⚠⚠ 警告：--skip-ci-gate 已启用！仅跳过 CI 检查，仍须在最新、干净的 main 上发版。");

  const branch = commandOutput(run, cwd, "git", ["branch", "--show-current"], "无法检查当前分支");
  if (branch !== "main") throw new Error(`发版必须在 main 分支（当前：${branch || "游离 HEAD"}）。`);
  assertCleanWorktree({ cwd, run });

  // Fetch main explicitly: even a single-branch clone's stale tracking ref must not pass.
  commandOutput(run, cwd, "git", ["fetch", "--no-tags", "origin", "+refs/heads/main:refs/remotes/origin/main"],
    "git fetch origin 失败，无法确认最新 main");
  const revision = commandOutput(run, cwd, "git", ["rev-parse", "--verify", "HEAD"], "无法读取本地 HEAD");
  const upstream = commandOutput(run, cwd, "git", ["rev-parse", "--verify", "refs/remotes/origin/main"], "无法读取 origin/main");
  if (!/^[a-f0-9]{40}$/.test(revision) || !/^[a-f0-9]{40}$/.test(upstream)) throw new Error("无法确认 main 的提交 SHA。");
  if (revision !== upstream) {
    throw new Error(`本地 HEAD 与最新 origin/main 不一致（不允许落后、领先或分叉）：\n  HEAD        ${revision}\n  origin/main ${upstream}\n请先同步 main 后再发版。`);
  }
  if (expectedRevision !== undefined && revision !== expectedRevision) {
    throw new Error(`构建期间 main 的提交已变更（${expectedRevision} → ${revision}），请重新构建，不要上传旧产物。`);
  }
  if (!skipCiGate) assertCiPassed(run, cwd, revision);

  log(`✓ 发版门槛：main ${revision} 与 origin/main 一致，工作区干净，${skipCiGate ? "CI 已跳过" : "CI check 已通过"}。`);
  return revision;
}
