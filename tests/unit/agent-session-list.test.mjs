import assert from "node:assert/strict";
import test from "node:test";
import {
  countActiveSessions,
  isSessionWaiting,
  minutesAgo,
  modelLabel,
  sameAgentSessions,
  sessionProject,
  uniqueSessions,
} from "../../src/features/agent-status/sessionList.ts";
import { getAgentVisualState } from "../../src/features/agent-status/status.ts";
import { resolveIslandPage } from "../../src/windows/island/features.ts";

const session = (overrides = {}) => ({
  provider: "claudeCode",
  sessionId: "s1",
  cwd: "E:\\Projects\\fly-island",
  title: "设置界面完善思路",
  model: "Opus 5.5",
  effort: "medium",
  phase: "running",
  lastMessage: "先看一下现有代码。",
  updatedAt: 1_800_000_000_000,
  ...overrides,
});

test("only live running phases count and turn the island's light blue", () => {
  const sessions = [
    session({ sessionId: "s2", phase: "stale" }),
    session({ sessionId: "s3", phase: "completed", closed: false }),
    session({ sessionId: "s4", phase: "failed" }),
    session({ sessionId: "s5", phase: "waiting" }),
    session({ sessionId: "s6", phase: "idle", closed: false }),
    session({ sessionId: "s7", phase: "running", closed: true }),
  ];
  const completed = { phase: "completed", updatedAt: 0 };
  const snapshot = { claudeCode: completed, codex: completed };
  assert.equal(countActiveSessions(sessions), 0);
  assert.equal(getAgentVisualState(snapshot, countActiveSessions(sessions), sessions.some(isSessionWaiting)), "waiting");
  const providers = ["claudeCode", "codex", "codebuddy", "workbuddy", "antigravity", "cursor", "kimiCode", "dsh", "hermes", "plugin"];
  const running = providers.map((provider) => session({ provider, closed: false }));
  assert.equal(countActiveSessions([...sessions, ...running]), providers.length);
  assert.equal(getAgentVisualState(snapshot, countActiveSessions(running)), "running");
  assert.equal(countActiveSessions([]), 0);
});

test("a poll with nothing new shown keeps the same list", () => {
  const list = [session()];
  assert.equal(sameAgentSessions(list, [session({ updatedAt: list[0].updatedAt + 5_000 })]), true);
  assert.equal(sameAgentSessions(list, [session({ phase: "completed" })]), false);
  assert.equal(sameAgentSessions(list, [session({ lastMessage: "做完了" })]), false);
  assert.equal(sameAgentSessions(list, [session({ updatedAt: list[0].updatedAt + 61_000 })]), false);
  assert.equal(sameAgentSessions(list, []), false);
  // Fields the list groups or renders by must count as a change too.
  const base = [session({ host: { name: "Windows Terminal", exe: "wt.exe", kind: "app" }, todos: { done: 1, total: 3, current: "a" } })];
  assert.equal(sameAgentSessions(base, [{ ...base[0], remoteHost: "zcm6" }]), false);
  assert.equal(sameAgentSessions(base, [{ ...base[0], pluginId: "p1" }]), false);
  assert.equal(sameAgentSessions(base, [{ ...base[0], pluginAction: "open" }]), false);
  assert.equal(sameAgentSessions(base, [{ ...base[0], host: { ...base[0].host, kind: "terminal" } }]), false);
  for (const field of [{ done: 2 }, { total: 4 }, { current: "b" }]) {
    assert.equal(sameAgentSessions(base, [{ ...base[0], todos: { ...base[0].todos, ...field } }]), false);
  }
  assert.equal(sameAgentSessions(base, [{ ...base[0], todos: { done: 1, total: 3, current: "a" } }]), true);
});

test("labels for the session rows", () => {
  assert.equal(sessionProject("E:\\Projects\\fly-island\\"), "fly-island");
  assert.equal(sessionProject("/home/me/repo"), "repo");
  assert.equal(sessionProject(null), null);
  // A worktree shows the project it belongs to, not its own folder.
  assert.equal(sessionProject("E:\\Projects\\fly-island-lanes\\3"), "fly-island");
  assert.equal(sessionProject("E:\\Projects\\fly-island-lane-2"), "fly-island");
  assert.equal(sessionProject("/home/me/repo/.claude/worktrees/fix-tabs"), "repo");
  assert.equal(sessionProject("E:\\Projects\\-lanes\\3"), "3");
  assert.equal(sessionProject("E:\\Projects\\build\\3"), "3");
  assert.equal(modelLabel("Opus 5.5", "medium"), "Opus 5.5 · Medium");
  assert.equal(modelLabel("gpt-6-astra", null), "gpt-6-astra");
  assert.equal(modelLabel(null, null), null);
  assert.equal(minutesAgo(1_000_000, 1_000_000 + 59_000), 0);
  assert.equal(minutesAgo(1_000_000, 1_000_000 + 125_000), 2);
  assert.equal(minutesAgo(2_000_000, 1_000_000), 0);
});

test("the Agent page follows the AI Agent switch", () => {
  const features = { todo: true, music: true, clipboard: true, shelf: true, qq: true, wechat: true, qqMail: true, agents: true };
  assert.equal(resolveIslandPage("agents", features), "agents");
  assert.equal(resolveIslandPage("agents", { ...features, agents: false }), "todo");
  const onlyAgents = { todo: false, music: false, clipboard: false, shelf: false, qq: false, wechat: false, qqMail: false, agents: true };
  assert.equal(resolveIslandPage("todo", onlyAgents), "agents");
});

test("the Agent page fits the session rows set in Settings", async () => {
  const { getAgentPageExpandedHeight } = await import("../../src/windows/island/layout.ts");
  const { normalizeSettings, DEFAULT_SETTINGS, MAX_AGENT_VISIBLE_ROWS } = await import("../../src/features/appearance/settings.ts");
  // Flat rows: three full rows take far less room than the old cards (429px).
  assert.equal(getAgentPageExpandedHeight(3), 316);
  // Each extra session adds one full row and its gap.
  assert.equal(getAgentPageExpandedHeight(4) - getAgentPageExpandedHeight(3), 80);
  // The tallest choice with a quota row and 120% text still fits the native window.
  assert.ok(getAgentPageExpandedHeight(MAX_AGENT_VISIBLE_ROWS, 1, "list", 1.2) <= 800);
  // Cards (62px, 6px apart) and compact rows (34px, 4px apart) size the page by their own rows.
  assert.equal(getAgentPageExpandedHeight(4, 0, "cards") - getAgentPageExpandedHeight(3, 0, "cards"), 68);
  assert.equal(getAgentPageExpandedHeight(4, 0, "compact") - getAgentPageExpandedHeight(3, 0, "compact"), 38);
  // Fewer listed sessions than the setting shrink the panel to the actual count; more cap at maxRows.
  assert.equal(getAgentPageExpandedHeight(5, 0, "list", 1, 2), getAgentPageExpandedHeight(2, 0, "list", 1));
  assert.equal(getAgentPageExpandedHeight(5, 0, "list", 1, 5), getAgentPageExpandedHeight(5, 0, "list", 1));
  assert.equal(getAgentPageExpandedHeight(5, 0, "list", 1, 8), getAgentPageExpandedHeight(5, 0, "list", 1));
  assert.equal(getAgentPageExpandedHeight(5, 1, "list", 1.2, 2), getAgentPageExpandedHeight(2, 1, "list", 1.2));
  assert.equal(getAgentPageExpandedHeight(5, 0, "cards", 1, 1), 140);
  assert.equal(getAgentPageExpandedHeight(5, 0, "cards", 1, 2), getAgentPageExpandedHeight(2, 0, "cards", 1));
  assert.equal(getAgentPageExpandedHeight(5, 0, "cards", 1, 5), getAgentPageExpandedHeight(5, 0, "cards", 1));
  assert.equal(getAgentPageExpandedHeight(5, 0, "cards", 1, 7), getAgentPageExpandedHeight(5, 0, "cards", 1));
  assert.equal(getAgentPageExpandedHeight(5, 1, "cards", 1, 2), getAgentPageExpandedHeight(2, 1, "cards", 1));
  assert.equal(getAgentPageExpandedHeight(5, 0, "compact", 1, 2), getAgentPageExpandedHeight(2, 0, "compact", 1));
  // Zero sessions use the empty-state height (chrome 78 + empty 118 = 196), regardless of maxRows or view.
  assert.equal(getAgentPageExpandedHeight(5, 0, "list", 1, 0), 196);
  assert.equal(getAgentPageExpandedHeight(5, 0, "cards", 1, 0), 196);
  assert.equal(getAgentPageExpandedHeight(5, 0, "compact", 1, 0), 196);
  assert.equal(getAgentPageExpandedHeight(0, 0, "cards"), 196);
  assert.equal(getAgentPageExpandedHeight(5, 1, "list", 1.2, 0), 226);
  assert.equal(getAgentPageExpandedHeight(5, 1, "cards", 1, 0), 226);
  // Flat rows are the view; the view, archive motion and card effects are no longer settings,
  // so whatever an older version saved loads as the default.
  assert.equal(DEFAULT_SETTINGS.agentSessionView, "list");
  assert.equal(normalizeSettings({ agentSessionView: "cards" }).agentSessionView, "list");
  assert.equal(DEFAULT_SETTINGS.agentSessionSort, "recent");
  assert.equal(normalizeSettings({ agentSessionSort: "firstSeen" }).agentSessionSort, "firstSeen");
  assert.equal(normalizeSettings({ agentSessionGroup: "project" }).agentSessionGroup, "project");
  assert.equal(normalizeSettings({ agentSessionGroup: "tree" }).agentSessionGroup, "computer");
  assert.equal(normalizeSettings({ agentArchiveMotion: "dissolve" }).agentArchiveMotion, "slide");
  assert.equal(normalizeSettings({ agentCardEffects: "sparkle" }).agentCardEffects, "off");
  assert.equal(normalizeSettings({ agentVisibleRows: 5 }).agentVisibleRows, 5);
  assert.equal(normalizeSettings({ agentVisibleRows: 3.8 }).agentVisibleRows, 4);
  assert.equal(normalizeSettings({ agentVisibleRows: 9 }).agentVisibleRows, 5);
  assert.equal(normalizeSettings({ agentVisibleRows: 1 }).agentVisibleRows, 2);
  assert.equal(normalizeSettings({ agentVisibleRows: Infinity }).agentVisibleRows, 2);
  assert.equal(normalizeSettings({ agentVisibleRows: "5" }).agentVisibleRows, 2);
  assert.equal(DEFAULT_SETTINGS.agentVisibleRows, 2);
  // The three session sources are switches that stay off once saved off.
  assert.equal(normalizeSettings({ agentShowClaudeCode: false }).agentShowClaudeCode, false);
  assert.equal(normalizeSettings({ agentShowCodex: false }).agentShowCodex, false);
  assert.equal(normalizeSettings({ agentShowClaudeCode: "no" }).agentShowClaudeCode, true);
  assert.equal(normalizeSettings(null).agentShowCodex, true);
  // Running time is still not a setting.
  assert.equal(normalizeSettings({ agentShowElapsed: true }).agentShowElapsed, false);
  assert.equal(DEFAULT_SETTINGS.agentSessionHours, 2);
});

test("sessions arrange by light or time, under computer, project or no headings", async () => {
  const { arrangeSessions } = await import("../../src/features/agent-status/sessionList.ts");
  const s = (id, updatedAt, phase = "completed", extra = {}) => ({ provider: "claudeCode", sessionId: id, phase, updatedAt, cwd: null, ...extra });
  const ids = (groups) => groups.map((group) => [group.host, group.project, group.sessions.map((session) => session.sessionId)]);
  const sessions = [
    s("done", 50),
    s("asks", 10, "completed", { replyAsks: true }),
    s("waits", 20, "waiting", { remoteHost: "zcm6", cwd: "/home/u/fly-island" }),
    s("runs", 40, "running", { cwd: "E:/fly-island-lanes/3" }),
    s("old", 30, "running", { remoteHost: "nc-e" }),
  ];
  assert.deepEqual(ids(arrangeSessions(sessions, "status", "computer")), [
    [null, null, ["asks", "runs", "done"]],
    ["zcm6", null, ["waits"]],
    ["nc-e", null, ["old"]],
  ]);
  assert.deepEqual(ids(arrangeSessions(sessions, "recent", "none")), [[null, null, ["done", "runs", "old", "waits", "asks"]]]);
  assert.deepEqual(ids(arrangeSessions(sessions, "status", "project")), [
    ["zcm6", "fly-island", ["waits"]],
    [null, null, ["asks", "done"]],
    [null, "fly-island", ["runs"]],
    ["nc-e", null, ["old"]],
  ]);
  assert.deepEqual(ids(arrangeSessions([s("x", 1, "running", { remoteHost: "zcm6" })], "status", "computer")), [["zcm6", null, ["x"]]]);
  assert.deepEqual(arrangeSessions([], "status", "computer"), []);
  // First seen keeps the order a session had when the island first listed it, however it writes after.
  const first = [s("a", 100), s("b", 200)];
  assert.deepEqual(ids(arrangeSessions(first, "firstSeen", "none"))[0][2], ["b", "a"]);
  assert.deepEqual(ids(arrangeSessions([s("a", 900), s("b", 200), s("c", 300)], "firstSeen", "none"))[0][2], ["c", "b", "a"]);
});

test("a session listed twice (a Codex thread over several rollout pages) keeps only its newest entry", () => {
  const older = session({ provider: "codex", sessionId: "t1", lastMessage: "第一页", updatedAt: 1_000 });
  const newer = session({ provider: "codex", sessionId: "t1", lastMessage: "最新一页", updatedAt: 2_000 });
  const other = session({ sessionId: "t1" });
  assert.deepEqual(uniqueSessions([older, other, newer]), [other, newer]);
  const distinct = [newer, other];
  assert.equal(uniqueSessions(distinct), distinct);
});

test("a finished session with background tasks stays in the expanded list but is not counted", async () => {
  const { isSessionActive } = await import("../../src/features/agent-status/sessionList.ts");
  const done = session({ phase: "completed" });
  assert.equal(countActiveSessions([done]), 0);
  assert.equal(countActiveSessions([{ ...done, backgroundTasks: 1 }]), 0);
  assert.equal(isSessionActive({ phase: "completed", backgroundTasks: 1 }), true);
  assert.equal(isSessionActive({ phase: "failed", backgroundTasks: 1 }), false);
});
