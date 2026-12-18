import assert from "node:assert/strict";
import test from "node:test";
import { estimateAgentListHeight, measureVisibleAgentListHeight } from "../../src/features/agent-status/listHeight.ts";
import { getExpandedIslandHeight, getForecastExpandedHeight } from "../../src/windows/island/expandedHeight.ts";
import { getAgentPageExpandedHeight } from "../../src/windows/island/layout.ts";

const makeSession = (id, overrides = {}) => ({
  provider: "claudeCode",
  sessionId: id,
  cwd: `E:\\Projects\\proj-${id}`,
  title: `会话 ${id}`,
  model: "Opus 5.5",
  effort: "medium",
  phase: "completed",
  lastMessage: null,
  updatedAt: 1_800_000_000_000,
  turnStartedAt: null,
  host: null,
  ...overrides,
});

const baseExpandedInput = (overrides = {}) => ({
  page: "agents",
  todoPageMode: "today",
  todos: [],
  hasMediaCommandError: false,
  messageSource: "qq",
  isReadingMail: false,
  maxPanelHeight: 490,
  clipboardVisibleRows: 4,
  todoVisibleRows: 8,
  agentVisibleRows: 4,
  agentUsageLines: 1,
  ...overrides,
});

test("wireless battery uses the device dashboard height within the user's panel limit", () => {
  for (const maxPanelHeight of [320, 490]) {
    const height = getExpandedIslandHeight(baseExpandedInput({ page: "plugin:wireless-battery", maxPanelHeight }));
    assert.equal(height, Math.min(420, maxPanelHeight));
    assert.equal(height, getExpandedIslandHeight(baseExpandedInput({ page: "plugin:device-battery", maxPanelHeight })));
  }
});

test("measureVisibleAgentListHeight sums up to maxRows sessions and only their leading headings", () => {
  const compact = (count) => Array.from({ length: count }, () => ({ isSession: true, height: 36 }));
  assert.equal(measureVisibleAgentListHeight([], 4, 2), 0);
  assert.equal(measureVisibleAgentListHeight(compact(1), 4, 2), 36);
  assert.equal(measureVisibleAgentListHeight(compact(3), 4, 2), 112);
  assert.equal(measureVisibleAgentListHeight(compact(5), 4, 2), 150);
  assert.equal(measureVisibleAgentListHeight(compact(8), 4, 2), 150);
  assert.equal(measureVisibleAgentListHeight(compact(5), 0, 2), 0);

  // Headings before/between the first 4 sessions are counted; the heading for the 5th is not.
  const grouped = [
    { isSession: false, height: 23 },
    { isSession: true, height: 36 },
    { isSession: true, height: 36 },
    { isSession: false, height: 23 },
    { isSession: true, height: 59 },
    { isSession: false, height: 23 },
    { isSession: true, height: 36 },
    { isSession: false, height: 23 },
    { isSession: true, height: 78 },
  ];
  // 3 headings (69) + 4 sessions (36+36+59+36 = 167) + 6 gaps (12) = 248
  assert.equal(measureVisibleAgentListHeight(grouped, 4, 2), 248);
  // Cards view gap (6px) and compact view gap (4px).
  assert.equal(
    measureVisibleAgentListHeight([{ isSession: true, height: 62 }, { isSession: true, height: 62 }, { isSession: true, height: 62 }], 2, 6),
    130,
  );
  assert.equal(
    measureVisibleAgentListHeight([{ isSession: true, height: 34 }, { isSession: true, height: 34 }, { isSession: true, height: 34 }], 2, 4),
    72,
  );
});

test("estimateAgentListHeight follows compact vs full rows, grouping, sorting, views and fontScale", () => {
  // Exact screenshot shape: 5 finished/yourTurn sessions, maxRows=4, recent, ungrouped.
  const fiveFolded = [
    makeSession("1", { updatedAt: 500, replyAsks: true }),
    makeSession("2", { updatedAt: 400 }),
    makeSession("3", { updatedAt: 300 }),
    makeSession("4", { updatedAt: 200 }),
    makeSession("5", { updatedAt: 100 }),
  ];
  assert.equal(
    estimateAgentListHeight(fiveFolded, { maxRows: 4, view: "list", sort: "recent", group: "none" }),
    150,
  );
  // Fewer than maxRows shrinks to actual session count (1 and 3 sessions).
  assert.equal(
    estimateAgentListHeight(fiveFolded.slice(0, 1), { maxRows: 4, view: "list", sort: "recent", group: "none" }),
    36,
  );
  assert.equal(
    estimateAgentListHeight(fiveFolded.slice(0, 3), { maxRows: 4, view: "list", sort: "recent", group: "none" }),
    112,
  );
  // Grouping by project includes 4 headings (23px each) for 4 distinct projects + 7 gaps of 2px.
  assert.equal(
    estimateAgentListHeight(fiveFolded, { maxRows: 4, view: "list", sort: "recent", group: "project" }),
    4 * 23 + 4 * 36 + 7 * 2,
  );
  // Computer grouping adds no headings when every session is local, and adds headings once a remote host appears.
  assert.equal(
    estimateAgentListHeight(fiveFolded, { maxRows: 4, view: "list", sort: "recent", group: "computer" }),
    150,
  );
  const withRemote = [
    makeSession("1", { updatedAt: 500 }),
    makeSession("2", { updatedAt: 400, remoteHost: "dev-box" }),
  ];
  assert.equal(
    estimateAgentListHeight(withRemote, { maxRows: 4, view: "list", sort: "recent", group: "computer" }),
    2 * 23 + 2 * 36 + 3 * 2,
  );
  // Sorting by status promotes an older running session into the top 4 and grows the height.
  const olderRunning = [
    makeSession("1", { updatedAt: 500 }),
    makeSession("2", { updatedAt: 400 }),
    makeSession("3", { updatedAt: 300 }),
    makeSession("4", { updatedAt: 200 }),
    makeSession("5", { updatedAt: 100, phase: "running", lastPrompt: "修一下空白", currentTool: { name: "Bash", detail: "pnpm test" } }),
  ];
  const recentHeight = estimateAgentListHeight(olderRunning, { maxRows: 4, view: "list", sort: "recent", group: "none" });
  const statusHeight = estimateAgentListHeight(olderRunning, { maxRows: 4, view: "list", sort: "status", group: "none" });
  assert.equal(recentHeight, 150);
  assert.equal(statusHeight, 78 + 3 * 36 + 3 * 2);
  // Turning off showActivity folds a tool/prompt-only active row back to 36px.
  assert.equal(
    estimateAgentListHeight(olderRunning, { maxRows: 4, view: "list", sort: "status", group: "none", showActivity: false }),
    150,
  );
  // Cards and compact views size by their own row heights and gaps.
  assert.equal(
    estimateAgentListHeight(fiveFolded, { maxRows: 4, view: "cards", sort: "recent", group: "none" }),
    4 * 62 + 3 * 6,
  );
  assert.equal(
    estimateAgentListHeight(fiveFolded, { maxRows: 4, view: "compact", sort: "recent", group: "none" }),
    4 * 34 + 3 * 4,
  );
  // Larger font scale keeps compact rows at 36px and grows active text lines.
  assert.equal(
    estimateAgentListHeight(fiveFolded, { maxRows: 4, view: "list", sort: "recent", group: "none", fontScale: 1.2 }),
    150,
  );
  assert.ok(
    estimateAgentListHeight(olderRunning, { maxRows: 4, view: "list", sort: "status", group: "none", fontScale: 1.2 }) > statusHeight,
  );
});

test("getExpandedIslandHeight sizes the Agent page from measured or estimated content height", () => {
  const fiveFolded = Array.from({ length: 5 }, (_, index) =>
    makeSession(String(index + 1), { updatedAt: 1000 - index * 100, replyAsks: index === 0 }),
  );
  const eightFolded = Array.from({ length: 8 }, (_, index) =>
    makeSession(String(index + 1), { updatedAt: 1000 - index * 100 }),
  );
  // Chrome (78) + 1 quota row (30) + actual visible list height.
  assert.equal(
    getExpandedIslandHeight(baseExpandedInput({ agentSessions: fiveFolded, agentSessionGroup: "none" })),
    78 + 30 + 150,
  );
  assert.equal(
    getExpandedIslandHeight(baseExpandedInput({ agentSessions: fiveFolded.slice(0, 1), agentSessionGroup: "none" })),
    78 + 30 + 36,
  );
  assert.equal(
    getExpandedIslandHeight(baseExpandedInput({ agentSessions: fiveFolded.slice(0, 3), agentSessionGroup: "none" })),
    78 + 30 + 112,
  );
  assert.equal(
    getExpandedIslandHeight(baseExpandedInput({ agentSessions: eightFolded, agentSessionGroup: "none" })),
    78 + 30 + 150,
  );
  // Measured DOM height takes precedence over estimate (rounded up) when sessions > 0.
  assert.equal(
    getExpandedIslandHeight(baseExpandedInput({ agentSessions: fiveFolded, agentSessionGroup: "none", agentListHeight: 173.2 })),
    78 + 30 + 174,
  );
  // Zero sessions ignore any stale measured list height and return the empty-state height.
  assert.equal(
    getExpandedIslandHeight(baseExpandedInput({ agentSessionCount: 0, agentSessions: [], agentListHeight: 240 })),
    78 + 30 + 118,
  );
  assert.equal(
    getExpandedIslandHeight(baseExpandedInput({ agentSessionCount: 0, agentSessions: [], agentUsageLines: 0, agentListHeight: 240 })),
    78 + 118,
  );
  // Alert / approval cards override the session list height.
  assert.equal(
    getExpandedIslandHeight(baseExpandedInput({ agentSessions: fiveFolded, agentListHeight: 150, agentAlertRowHeight: 92 })),
    78 + 92,
  );
  // Cards and compact views work with measured or estimated height.
  assert.equal(
    getExpandedIslandHeight(baseExpandedInput({ agentSessions: fiveFolded, agentSessionView: "cards", agentSessionGroup: "none", agentUsageLines: 0 })),
    78 + 4 * 62 + 3 * 6,
  );
  assert.equal(
    getExpandedIslandHeight(baseExpandedInput({ agentSessions: fiveFolded, agentSessionView: "compact", agentSessionGroup: "none", agentUsageLines: 0 })),
    78 + 4 * 34 + 3 * 4,
  );
  // Invalid or non-positive measured heights fall back cleanly to the row formula.
  assert.equal(getAgentPageExpandedHeight(4, 1, "list", 1, 5, 0), getAgentPageExpandedHeight(4, 1, "list", 1, 5));
  assert.equal(getAgentPageExpandedHeight(4, 1, "list", 1, 5, Number.NaN), getAgentPageExpandedHeight(4, 1, "list", 1, 5));
  // Other pages keep their own heights unaffected.
  assert.equal(getExpandedIslandHeight(baseExpandedInput({ page: "music" })), 320);
  assert.equal(getExpandedIslandHeight(baseExpandedInput({ page: "qq", messageSource: "qqMail", isReadingMail: true })), 450);
  // Forecast page grows with listed days and font scale, clamped to maxPanelHeight.
  assert.equal(getForecastExpandedHeight(0), 163);
  assert.equal(getForecastExpandedHeight(3), 163 + 7 + 3 * 37);
  assert.ok(getForecastExpandedHeight(3, 1.2) > getForecastExpandedHeight(3, 1));
  assert.equal(getExpandedIslandHeight(baseExpandedInput({ page: "forecast", forecastDays: 15, maxPanelHeight: 490 })), 490);
  // Note history follows the todo list's height instead of the fixed daily-note height.
  const sixTodos = Array.from({ length: 6 }, (_, index) => ({ id: `t${index}`, title: `Task ${index}`, completed: false, createdAt: 0 }));
  assert.equal(
    getExpandedIslandHeight(baseExpandedInput({ page: "todo", todoPageMode: "noteHistory", todos: sixTodos, todoVisibleRows: 8 })),
    getExpandedIslandHeight(baseExpandedInput({ page: "todo", todoPageMode: "today", todos: sixTodos, todoVisibleRows: 8 })),
  );
  assert.equal(
    getExpandedIslandHeight(baseExpandedInput({ page: "todo", todoPageMode: "noteHistory", todos: sixTodos, todoListHeight: 240, todoVisibleRows: 8 })),
    getExpandedIslandHeight(baseExpandedInput({ page: "todo", todoPageMode: "today", todos: sixTodos, todoListHeight: 240, todoVisibleRows: 8 })),
  );
});

test("quick links editing page fits the measured editor height within the panel cap", () => {
  const editing = { editing: true, rows: 1, editorHeight: 600 };
  assert.equal(
    getExpandedIslandHeight(baseExpandedInput({ page: "plugin:quickLinks", pluginPanel: editing, maxPanelHeight: 900 })),
    86 + 26 + 600,
  );
  assert.equal(
    getExpandedIslandHeight(baseExpandedInput({ page: "plugin:quickLinks", pluginPanel: editing, maxPanelHeight: 490 })),
    490,
  );
  assert.equal(
    getExpandedIslandHeight(baseExpandedInput({ page: "plugin:quickLinks", pluginPanel: { editing: true, rows: 1, editorHeight: 760 }, maxPanelHeight: 490 })),
    490,
  );
  assert.equal(
    getExpandedIslandHeight(baseExpandedInput({ page: "plugin:quickLinks", pluginPanel: { editing: true, rows: 1 }, maxPanelHeight: 490 })),
    86 + 26 + 360,
  );
  assert.equal(
    getExpandedIslandHeight(baseExpandedInput({ page: "plugin:quickLinks", pluginPanel: { editing: false, rows: 1 }, maxPanelHeight: 490 })),
    300,
  );
  assert.equal(
    getExpandedIslandHeight(baseExpandedInput({ page: "plugin:quickLinks", pluginPanel: { editing: false, rows: 1 }, maxPanelHeight: 260 })),
    260,
  );
});
