// End-to-end height checks for the Agent page inside the real IslandApp (plus cards/compact views):
// reproduces the 4-provider-ring + 5-session + maxRows=4 screenshot, checks 0/1/3/5/8 sessions,
// live setting/group/sort/usage/font changes, and ensures bottom blank space stays <= 12px.
import { act, StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import { AgentSessionsPanel } from "../../src/features/agent-status/AgentSessionsPanel";
import type { AgentSessionSummary } from "../../src/features/agent-status/api";
import type { AgentSessionGroup, AgentSessionView } from "../../src/features/appearance/types";
import { getExpandedIslandHeight } from "../../src/windows/island/expandedHeight";
import { DEFAULT_MEDIA_STATE } from "../../src/features/media/mediaState";

const SETTINGS_STORAGE_KEY = "fly-island-settings";

Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: true });

const original = new Map(Object.entries(localStorage).filter(([key]) => key.startsWith("fly-island-")));
const restore = () => {
  for (const key of Object.keys(localStorage).filter((key) => key.startsWith("fly-island-"))) localStorage.removeItem(key);
  for (const [key, value] of original) localStorage.setItem(key, value);
};
window.addEventListener("beforeunload", restore);
for (const key of original.keys()) localStorage.removeItem(key);

const now = Date.now();
const session = (id: string, overrides: Partial<AgentSessionSummary> = {}): AgentSessionSummary => ({
  provider: "claudeCode",
  sessionId: id,
  cwd: `E:\\Projects\\proj-${id}`,
  title: `会话 ${id}`,
  model: "Opus 5.5",
  effort: "medium",
  phase: "completed",
  lastMessage: null,
  updatedAt: now - 60_000,
  turnStartedAt: null,
  host: { name: "Windows Terminal", exe: null, kind: "terminal" },
  ...overrides,
});

// Screenshot-equivalent data: 5 sessions (1 "等你回复" yourTurn + 4 finished), 4 quota providers, maxRows = 4.
const FIVE_SCREENSHOT_SESSIONS: AgentSessionSummary[] = [
  session("s1", { provider: "claudeCode", title: "排查 Agent 列表下方空白", replyAsks: true, updatedAt: now - 60_000 }),
  session("s2", { provider: "codex", title: "同步回归测试基线", updatedAt: now - 2 * 60_000 }),
  session("s3", { provider: "claudeCode", title: "整理版本发布说明", updatedAt: now - 5 * 60_000 }),
  session("s4", { provider: "dsh", title: "检查本地会话缓存", updatedAt: now - 10 * 60_000 }),
  session("s5", { provider: "workbuddy", title: "梳理文档链接", updatedAt: now - 20 * 60_000 }),
];

const MIXED_FIVE_SESSIONS: AgentSessionSummary[] = [
  session("m1", { provider: "claudeCode", phase: "running", title: "执行单元测试", lastMessage: "正在运行 779 项前端单测。", updatedAt: now - 20_000, turnStartedAt: now - 60_000 }),
  session("m2", { provider: "codex", title: "等你回复的会话", replyAsks: true, updatedAt: now - 2 * 60_000 }),
  session("m3", { provider: "claudeCode", cwd: "E:\\Projects\\alpha", title: "已完成任务 A", updatedAt: now - 4 * 60_000 }),
  session("m4", { provider: "dsh", cwd: "E:\\Projects\\beta", title: "已完成任务 B", updatedAt: now - 6 * 60_000 }),
  session("m5", {
    provider: "claudeCode", cwd: "E:\\Projects\\gamma", phase: "running", title: "较早但仍在运行的双行会话",
    lastMessage: "这是一条足够长的回复内容，用来确保在 520px 宽的列表里稳定折成两行显示，测试切换排序后高度是否实时跟随增长而不截断。",
    updatedAt: now - 30 * 60_000, turnStartedAt: now - 35 * 60_000,
  }),
];

const THREE_MIXED_SESSIONS: AgentSessionSummary[] = [
  session("t1", {
    provider: "claudeCode", phase: "running", title: "双行运行中会话",
    lastMessage: "24 个测试全部通过。接下来用真实数据看看列表的实际效果和耗时，再决定要不要给第一句提问加缓存，顺便检查一下项目名是不是会话开始时的目录…",
    updatedAt: now - 10_000, turnStartedAt: now - 90_000,
  }),
  session("t2", { provider: "codex", phase: "waiting", title: "单行等待会话", lastMessage: "需要确认是否继续？", updatedAt: now - 2 * 60_000 }),
  session("t3", { provider: "claudeCode", phase: "completed", title: "已折叠完成会话", updatedAt: now - 8 * 60_000 }),
];

const EIGHT_SESSIONS: AgentSessionSummary[] = Array.from({ length: 8 }, (_, index) =>
  session(`e${index + 1}`, {
    provider: (["claudeCode", "codex", "dsh", "workbuddy"] as const)[index % 4],
    title: `批量会话 #${index + 1}`,
    updatedAt: now - (index + 1) * 60_000,
    replyAsks: index === 0,
  }),
);

let currentSessions: AgentSessionSummary[] = FIVE_SCREENSHOT_SESSIONS;
let interaction: Record<string, unknown> = {};
const initialSettings = {
  agentStatusEnabled: true,
  agentVisibleRows: 4,
  agentSessionSort: "recent",
  agentSessionGroup: "none",
  agentShowUsage: true,
  agentQuotaSources: ["claudeCode", "codex", "dsh", "workbuddy"],
  agentAlertWaiting: false,
  agentAlertCompleted: false,
  agentAlertFailed: false,
  islandFontPercent: 100,
};

localStorage.setItem(LOCALE_STORAGE_KEY, "zh-CN");
localStorage.setItem("fly-island-last-page", "agents");
localStorage.setItem("fly-island-detached-settings", "false");
localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(initialSettings));

mockIPC((command, payload) => {
  const args = (payload ?? {}) as Record<string, unknown>;
  switch (command) {
    case "list_agent_sessions": return currentSessions;
    case "get_agent_status": return { codex: { phase: "idle", updatedAt: 0 }, claudeCode: { phase: "idle", updatedAt: 0 }, updatedAt: now, statusPath: "" };
    case "get_agent_usage":
    case "get_codex_usage":
      return { updatedAt: now, plan: "Max", fiveHour: { name: "", used: 30, resetsAt: now + 3_600_000 }, sevenDay: { name: "", used: 45, resetsAt: now + 86_400_000 }, models: [] };
    case "get_dsh_usage":
      return { updatedAt: now, available: true, source: "dshApi", wallets: [{ currency: "CNY", total: "18.50", granted: "0", toppedUp: "18.50" }] };
    case "get_workbuddy_usage":
      return { status: "connected", usage: { remaining: 240, total: 500, updatedAt: now } };
    case "set_island_interaction": interaction = args; return "disabled";
    case "get_island_top_attachment": return true;
    case "get_media_state": return { ...DEFAULT_MEDIA_STATE, updatedAt: now };
    case "get_audio_level": return { active: false, peak: 0, updatedAt: now };
    case "get_clipboard_history": return { settings: { enabled: false, captureImages: false, maxItems: 50, shortcut: "", shortcutEnabled: false }, items: [] };
    case "get_file_shelf": return { items: [] };
    case "get_qq_notification_state": return { revision: 1, enabled: false, status: "off", items: [], error: null };
    case "get_qq_mail_state": return [];
    case "get_foreground_fullscreen": return { active: false, onIslandMonitor: false };
    case "agent_sessions_in_front":
    case "agent_approval_pending":
    case "list_notification_app_entries":
    case "get_captured_notifications":
    case "get_notification_history": return [];
    case "list_plugin_views": return { views: [], status: [] };
    case "get_agent_hooks_state": return { claudeCode: "installed", codex: "installed" };
    case "get_reply_marker_state": return { installed: false, outdated: false, path: "", content: "" };
    case "plugin:window|is_visible": return true;
    default: return null;
  }
}, { shouldMockEvents: true });
mockWindows("main");

const { IslandApp } = await import("../../src/windows/island/IslandApp");
const root = createRoot(document.getElementById("root")!);
const results = document.getElementById("results")!;
const messages: string[] = [];
const check = (condition: unknown, label: string) => {
  if (!condition) throw new Error(label);
  messages.push(`PASS ${label}`);
};
const wait = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const updateSettings = async (patch: Record<string, unknown>) => {
  const next = { ...JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) ?? "{}"), ...patch };
  const raw = JSON.stringify(next);
  localStorage.setItem(SETTINGS_STORAGE_KEY, raw);
  await act(async () => {
    window.dispatchEvent(new StorageEvent("storage", { key: SETTINGS_STORAGE_KEY, newValue: raw }));
  });
  await wait(80);
};
// Wait out any 640ms island motion window + 1000ms session poll interval so listAgentSessions refreshes cleanly.
const setSessions = async (next: AgentSessionSummary[]) => {
  currentSessions = next;
  await wait(1800);
};

const panel = () => document.querySelector<HTMLElement>(".island__expanded")!;
const list = () => document.querySelector<HTMLElement>(".agent-sessions__list")!;
const sessionItems = () => [...document.querySelectorAll<HTMLElement>(".agent-sessions__list > [data-session-key]")];
const measureGapAfter = (visibleCount: number) => {
  const expanded = panel();
  const scale = expanded.getBoundingClientRect().height / expanded.offsetHeight || 1;
  const rows = sessionItems();
  if (rows.length === 0) throw new Error(`会话列表为空（panel=${expanded.offsetHeight}px）`);
  const target = rows[Math.min(visibleCount, rows.length) - 1];
  return (expanded.getBoundingClientRect().bottom - target.getBoundingClientRect().bottom) / scale;
};

try {
  await act(async () => { root.render(<StrictMode><I18nProvider><IslandApp /></I18nProvider></StrictMode>); });
  // Wait for StrictMode's initial poll interval (1000ms) so mocked sessions are loaded before expanding.
  await wait(1300);
  await act(async () => { document.querySelector<HTMLElement>(".island__open-button")!.click(); });
  await wait(700);

  // 1. Exact screenshot scenario: 4 quota rings + 5 compact/yourTurn sessions + maxRows = 4 + recent + none.
  const rings = [...document.querySelectorAll<HTMLElement>(".agent-quota__agent")];
  check(rings.length === 4 && rings.every((ring) => Math.abs(ring.getBoundingClientRect().top - rings[0].getBoundingClientRect().top) < 1),
    "4 个 provider 额度环在同一行显示");
  const gap5 = measureGapAfter(4);
  const rows5 = sessionItems();
  const expandedBox = panel().getBoundingClientRect();
  const fifthHeading = rows5[4].querySelector<HTMLElement>(".agent-session__heading")!.getBoundingClientRect();
  check(rows5.length === 5 && gap5 >= 0 && gap5 <= 12 && panel().offsetHeight === 258 && interaction.expandedHeight === 258,
    `截图场景（5 条会话、4 个额度环、最多显示 4 条）：面板高度贴合前 4 条（${panel().offsetHeight}px，底部留白 ${gap5.toFixed(1)}px）`);
  check(list().scrollHeight > list().clientHeight && list().dataset.fadeBottom !== undefined && fifthHeading.top >= expandedBox.bottom - 1,
    "超过最多显示 4 条时第 5 条在滚动区外并开启底部渐隐");
  list().scrollTop = list().scrollHeight;
  await wait(50);
  check(rows5[4].getBoundingClientRect().bottom <= panel().getBoundingClientRect().bottom + 1, "滚动列表后第 5 条会话完整可见");
  list().scrollTop = 0;

  // 2. 1 session with maxRows = 4: shrinks tightly below old 220px floor, no scroll, bottom blank <= 12px.
  await setSessions(FIVE_SCREENSHOT_SESSIONS.slice(0, 1));
  const gap1 = measureGapAfter(1);
  check(sessionItems().length === 1 && list().scrollHeight <= list().clientHeight && gap1 >= 0 && gap1 <= 12
    && panel().offsetHeight === 144 && interaction.expandedHeight === 144,
  `1 条会话时收缩到单行高度且底部无大片空白（${panel().offsetHeight}px，留白 ${gap1.toFixed(1)}px）`);

  // 3. 3 mixed-height sessions (78px + 59px + 36px) with maxRows = 4: fits all 3 tightly, no scroll.
  await setSessions(THREE_MIXED_SESSIONS);
  const gap3 = measureGapAfter(3);
  check(sessionItems().length === 3 && list().scrollHeight <= list().clientHeight && gap3 >= 0 && gap3 <= 12,
    `3 条不同高度会话（双行+单行+折叠）全部贴合不滚动（${panel().offsetHeight}px，留白 ${gap3.toFixed(1)}px）`);

  // 4. 8 sessions with maxRows = 4: height matches first 4, remaining 4 scroll.
  await setSessions(EIGHT_SESSIONS);
  const gap8 = measureGapAfter(4);
  check(sessionItems().length === 8 && list().scrollHeight > list().clientHeight && list().dataset.fadeBottom !== undefined
    && gap8 >= 0 && gap8 <= 12 && panel().offsetHeight === 258,
  `8 条会话最多显示 4 条时只按前 4 条定高并内部滚动（${panel().offsetHeight}px，留白 ${gap8.toFixed(1)}px）`);

  // 5. 0 sessions: empty state height (226px with usage).
  await setSessions([]);
  check(Boolean(document.querySelector(".agent-sessions__empty")) && panel().offsetHeight === 226,
    `0 条会话时恢复空状态高度（${panel().offsetHeight}px）`);

  // 6. Live changes: mixed 5 sessions -> group, sort, maxRows, fontScale, usage toggle.
  await setSessions(MIXED_FIVE_SESSIONS);
  const ungroupedRecentHeight = panel().offsetHeight;
  const gapMixed = measureGapAfter(4);
  check(gapMixed >= 0 && gapMixed <= 12 && list().scrollHeight > list().clientHeight,
    `混合 5 条会话（1 运行中 + 4 折叠）最多显示 4 条时无多余空白（${ungroupedRecentHeight}px，留白 ${gapMixed.toFixed(1)}px）`);

  await updateSettings({ agentSessionGroup: "project" });
  const projectHeadings = document.querySelectorAll(".agent-sessions__computer").length;
  const projectGap = measureGapAfter(4);
  check(projectHeadings >= 4 && panel().offsetHeight > ungroupedRecentHeight && projectGap >= 0 && projectGap <= 12,
    `切到按项目分组后自动计入分组标题高度，第 4 条不截断（${ungroupedRecentHeight} → ${panel().offsetHeight}px，留白 ${projectGap.toFixed(1)}px）`);

  await setSessions([
    MIXED_FIVE_SESSIONS[0],
    { ...MIXED_FIVE_SESSIONS[1], remoteHost: "dev-box", host: { name: "dev-box", exe: null, kind: "remote" } },
    MIXED_FIVE_SESSIONS[2],
  ]);
  await updateSettings({ agentSessionGroup: "computer" });
  const computerHeadings = document.querySelectorAll(".agent-sessions__computer").length;
  const computerGap = measureGapAfter(3);
  check(computerHeadings === 2 && list().scrollHeight <= list().clientHeight && computerGap >= 0 && computerGap <= 12,
    `按电脑分组含远程会话时计入本机/远程标题高度（${panel().offsetHeight}px，留白 ${computerGap.toFixed(1)}px）`);

  // Restore MIXED_FIVE_SESSIONS and switch back to ungrouped.
  await setSessions(MIXED_FIVE_SESSIONS);
  await updateSettings({ agentSessionGroup: "none" });
  check(panel().offsetHeight === ungroupedRecentHeight, `切回不分组后高度立即缩回（${panel().offsetHeight}px）`);

  // Live content height transition on an active session: 1-line -> 2-line -> completed compact row.
  const oneLine = session("live", { phase: "running", title: "实时回复变化", lastMessage: "短回复", turnStartedAt: now - 30_000 });
  const twoLine = { ...oneLine, lastMessage: "这是一条足够长的实时回复内容，会在 520px 宽的列表里折成两行，用来验证行高变化时岛屿面板高度实时跟随增长。" };
  const finished = { ...oneLine, phase: "completed" as const, lastMessage: null };
  await setSessions([oneLine]);
  const h1Line = panel().offsetHeight;
  await setSessions([twoLine]);
  const h2Line = panel().offsetHeight;
  const gap2Line = measureGapAfter(1);
  await setSessions([finished]);
  const hFinished = panel().offsetHeight;
  const gapFinished = measureGapAfter(1);
  check(h2Line > h1Line && hFinished < h1Line && gap2Line >= 0 && gap2Line <= 12 && gapFinished >= 0 && gapFinished <= 12,
    `会话回复从单行变双行再折叠完成时高度实时跟随（${h1Line} → ${h2Line} → ${hFinished}px）`);

  await setSessions(MIXED_FIVE_SESSIONS);
  await updateSettings({ agentSessionSort: "status" });
  const statusHeight = panel().offsetHeight;
  const statusGap = measureGapAfter(4);
  check(statusHeight > ungroupedRecentHeight && statusGap >= 0 && statusGap <= 12,
    `切到状态优先后双行运行会话进前 4 条，高度实时增长不截断（${ungroupedRecentHeight} → ${statusHeight}px，留白 ${statusGap.toFixed(1)}px）`);

  await updateSettings({ agentVisibleRows: 2 });
  const twoRowGap = measureGapAfter(2);
  check(panel().offsetHeight < statusHeight && list().scrollHeight > list().clientHeight && twoRowGap >= 0 && twoRowGap <= 12,
    `最多显示条数改为 2 后实时收缩且不留空白（${panel().offsetHeight}px，留白 ${twoRowGap.toFixed(1)}px）`);

  await updateSettings({ agentVisibleRows: 5 });
  const fiveRowGap = measureGapAfter(5);
  check(list().scrollHeight <= list().clientHeight && fiveRowGap >= 0 && fiveRowGap <= 12,
    `最多显示条数改为 5 后全部 5 条放下且不留空白（${panel().offsetHeight}px，留白 ${fiveRowGap.toFixed(1)}px）`);

  await updateSettings({ agentVisibleRows: 4, islandFontPercent: 120 });
  await wait(80);
  const largeFontGap = measureGapAfter(4);
  check(largeFontGap >= 0 && largeFontGap <= 12, `120% 字号下高度跟随重算且底部留白 ${largeFontGap.toFixed(1)}px <= 12px`);

  const withUsageHeight = panel().offsetHeight;
  await updateSettings({ agentShowUsage: false, islandFontPercent: 100 });
  await wait(80);
  const noUsageGap = measureGapAfter(4);
  check(panel().offsetHeight < withUsageHeight && noUsageGap >= 0 && noUsageGap <= 12,
    `关闭额度环后高度同步收缩且留白正常（${panel().offsetHeight}px，留白 ${noUsageGap.toFixed(1)}px）`);

  // 7. Cards and compact views (both ungrouped and grouped, across 1, 3, 5, 8 sessions with maxRows = 4).
  const viewsHost = document.getElementById("views")!;
  const viewsRoot = createRoot(viewsHost);
  function ViewHarness({ view, group, items }: { view: AgentSessionView; group: AgentSessionGroup; items: AgentSessionSummary[] }) {
    const [measured, setMeasured] = useState<number | null>(null);
    const height = getExpandedIslandHeight({
      page: "agents",
      todoPageMode: "today",
      todos: [],
      hasMediaCommandError: false,
      messageSource: "qq",
      isReadingMail: false,
      maxPanelHeight: 490,
      clipboardVisibleRows: 4,
      agentVisibleRows: 4,
      agentSessions: items,
      agentSessionView: view,
      agentSessionSort: "recent",
      agentSessionGroup: group,
      agentListHeight: measured,
      agentUsageLines: 0,
    });
    return (
      <div className="view-box" style={{ height: `${height - 86}px` }}>
        <AgentSessionsPanel
          sessions={items}
          view={view}
          sort="recent"
          group={group}
          hostDisplay="both"
          maxVisibleRows={4}
          onListHeightChange={setMeasured}
        />
      </div>
    );
  }
  for (const view of ["cards", "compact"] as const) {
    for (const group of ["none", "project"] as const) {
      for (const count of [1, 3, 5, 8]) {
        const subset = EIGHT_SESSIONS.slice(0, count);
        await act(async () => {
          viewsRoot.render(<StrictMode><I18nProvider><ViewHarness view={view} group={group} items={subset} /></I18nProvider></StrictMode>);
        });
        await wait(60);
        const box = viewsHost.querySelector<HTMLElement>(".view-box")!;
        const ul = viewsHost.querySelector<HTMLElement>(".agent-sessions__list")!;
        const rows = [...ul.querySelectorAll<HTMLElement>("[data-session-key]")];
        const lastVisible = rows[Math.min(4, count) - 1];
        // Island bottom is 20px below .island__content (.view-box).
        const gap = box.getBoundingClientRect().bottom + 20 - lastVisible.getBoundingClientRect().bottom;
        const scrollsOk = count <= 4 ? ul.scrollHeight <= ul.clientHeight : ul.scrollHeight > ul.clientHeight;
        check(scrollsOk && gap >= 0 && gap <= 12, `${view} 视图 / group=${group} / ${count} 条会话：留白 ${gap.toFixed(1)}px，滚动状态正确`);
      }
    }
  }
  viewsRoot.unmount();

  results.textContent = `${messages.join("\n")}\n\n全部 ${messages.length} 项检查通过。`;
  results.dataset.result = "passed";
} catch (error) {
  results.textContent = `${messages.join("\n")}\nFAIL ${String(error)}`;
  results.dataset.result = "failed";
  console.error(error);
} finally {
  restore();
}
