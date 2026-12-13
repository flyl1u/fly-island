import type { AgentUsage, DshProblem, DshUsage, RelayUsage, UsageWindow, WorkbuddyState, WorkbuddyUsage } from "./api";
import type { AgentQuotaSource } from "../appearance/types";
import type { SelectableQuotaSource } from "./quotaSelection";
import type { HoverCardLine } from "../../components/IslandHoverCard";
import type { PluginQuota } from "../plugins";
import type { Translations } from "../../i18n/types";

/**
 * A snapshot older than this no longer reads as current. The Claude desktop app samples about
 * every 15 minutes while it is open, so a shorter time would dim its numbers between samples.
 */
export const USAGE_STALE_MS = 45 * 60_000;

export type UsageLevel = "low" | "medium" | "high";

/** How close a window is to its limit, for its colour. */
export function usageLevel(used: number): UsageLevel {
  return used >= 85 ? "high" : used >= 50 ? "medium" : "low";
}

/** Whole days, hours and minutes until `resetsAt`; null when unknown or already past. */
export function untilReset(resetsAt: number | null, now: number) {
  if (resetsAt === null || resetsAt <= now) return null;
  const minutes = Math.ceil((resetsAt - now) / 60_000);
  return { days: Math.floor(minutes / 1440), hours: Math.floor((minutes % 1440) / 60), minutes: minutes % 60 };
}

/** The window to give a reset time for: the fullest one, as that is the one that will stop work. */
export function tightestWindow(usage: AgentUsage): UsageWindow | null {
  const windows = [usage.fiveHour, usage.sevenDay, ...usage.models].filter((window): window is UsageWindow => window !== null);
  return windows.reduce<UsageWindow | null>((tightest, window) => (tightest === null || window.used > tightest.used ? window : tightest), null);
}

export function isStale(usage: Pick<AgentUsage, "updatedAt">, now: number) {
  return usage.updatedAt !== null && now - usage.updatedAt > USAGE_STALE_MS;
}

/** Where the numbers come from and how old they are: the Agent page's usage line card. */
export function usageSourceLines(usage: AgentUsage, now: number, text: Translations["agent"]["usage"]): HoverCardLine[] {
  const lines: HoverCardLine[] = [];
  if (usage.updatedAt !== null) {
    const minutes = Math.max(0, Math.floor((now - usage.updatedAt) / 60_000));
    const source = { magpie: text.fromMagpie, codex: text.fromCodex, hud: text.fromHud, claudeDesktop: text.fromClaudeDesktop, kimi: text.fromKimi, zcode: text.fromZcode, antigravity: text.fromAntigravity }[usage.source ?? "hud"];
    lines.push({ text: text.updated(text.updatedAgo(minutes), source), muted: true });
  }
  return lines;
}

/**
 * `usage` without the windows whose reset time has passed: the snapshot still carries the
 * figure from before the reset (Codex writes a new one only when it is used again), and that
 * figure is no longer true. Usage elsewhere (another computer, the web) may have started the new
 * window, so its figure is unknown rather than 0: nothing is shown for it.
 */
export function withoutPastWindows(usage: AgentUsage | null, now: number): AgentUsage | null {
  if (!usage) return null;
  const live = (window: UsageWindow | null) => (window && window.resetsAt !== null && window.resetsAt <= now ? null : window);
  const models = usage.models.filter((window) => live(window));
  const fiveHour = live(usage.fiveHour);
  const sevenDay = live(usage.sevenDay);
  if (fiveHour === usage.fiveHour && sevenDay === usage.sevenDay && models.length === usage.models.length) return usage;
  return { ...usage, fiveHour, sevenDay, models };
}

/** Claude's and Codex's usage as last read, and when (for staleness and countdowns). */
export type AgentUsages = {
  plugins?: PluginQuota[];
  /** Quota sources enabled in settings that should keep a placeholder ring even when unreadable. */
  enabledSources?: readonly AgentQuotaSource[];
  claude: AgentUsage | null;
  codex: AgentUsage | null;
  dsh?: DshUsage | null;
  /** Why DSH shows no balance though it is set up; shown in place of its ring. */
  dshProblem?: DshProblem | null;
  workbuddy?: WorkbuddyUsage | null;
  /** The WorkBuddy sign-in state behind a missing balance: an expired or missing sign-in shows a re-login prompt instead of an unknown ring. */
  workbuddyStatus?: WorkbuddyState["status"] | null;
  /** Plugin-market agents: read only while installed and switched on (nativeAgents.ts). */
  kimi?: AgentUsage | null;
  zcode?: AgentUsage | null;
  antigravity?: AgentUsage | null;
  /** Third-party relay balances, one ring per configured account. */
  relay?: RelayUsage | null;
  readAt: number;
};

export const EMPTY_USAGES: AgentUsages = { claude: null, codex: null, dsh: null, readAt: 0 };
export const EMPTY_ANTIGRAVITY_USAGE: AgentUsage = { updatedAt: null, fiveHour: null, sevenDay: null, models: [], plan: null, source: "antigravity" };

export function filterQuotaUsages(usages: AgentUsages, sources: readonly SelectableQuotaSource[]): AgentUsages {
  return {
    // A packaged quota has no placeholder until the plugin publishes it.
    enabledSources: sources.filter((source): source is AgentQuotaSource => source !== "minimax"),
    claude: sources.includes("claudeCode") ? usages.claude : null,
    codex: sources.includes("codex") ? usages.codex : null,
    dsh: sources.includes("dsh") ? usages.dsh : null,
    dshProblem: sources.includes("dsh") ? usages.dshProblem : null,
    workbuddy: sources.includes("workbuddy") ? usages.workbuddy : null,
    workbuddyStatus: sources.includes("workbuddy") ? usages.workbuddyStatus ?? null : null,
    kimi: sources.includes("kimiCode") ? usages.kimi : null,
    zcode: sources.includes("zcode") ? usages.zcode : null,
    antigravity: sources.includes("antigravity") ? usages.antigravity : null,
    relay: sources.includes("relay") ? usages.relay : null,
    readAt: usages.readAt,
    plugins: sources.includes("minimax") ? usages.plugins : usages.plugins?.filter((quota) => !quota.id.startsWith("minimax/")),
  };
}

/** Has a window to show. */
export function hasUsageNumbers(usage: AgentUsage | null): boolean {
  return Boolean(usage && (usage.fiveHour || usage.sevenDay || usage.models.length > 0));
}

/**
 * The windows an agent's quota arcs show: 5-hour above, weekly below. A plan
 * with neither but one long window (Codex Free's 30 days, listed by its length as "30d") shows
 * that one below. Antigravity uses explicitly named 5-hour/weekly windows;
 * Z Code's trial quota stands in for the lower arc.
 * With `keepEmpty`, enabled sources keep an unknown ring pair even when no window is readable.
 * Null: no rings.
 */
export function quotaRings(usage: AgentUsage | null, keepEmpty = false): { outer: UsageWindow | null; inner: UsageWindow | null } | null {
  if (!usage) return null;
  // Old model-only snapshots cannot stand in for time windows. Keep the installed source
  // present even before its first successful dual-window read.
  if (usage.source === "antigravity") return { outer: usage.fiveHour, inner: usage.sevenDay };
  const outer = usage.fiveHour;
  const named = usage.source === "zcode";
  const fallback = named ? usage.models[0] : undefined;
  const inner = usage.sevenDay ?? (outer ? null : usage.models.find((window) => /^\d+d$/.test(window.name)) ?? fallback ?? null);
  return outer || inner || keepEmpty ? { outer, inner } : null;
}

/** The Agent page reserves one row when at least one selected source is enabled or has data. */
export function usageLineCount(usages: AgentUsages): number {
  return (usages.enabledSources?.length ?? 0) > 0 || quotaRings(usages.claude) || quotaRings(usages.codex) || quotaRings(usages.kimi ?? null) || quotaRings(usages.zcode ?? null) || quotaRings(usages.antigravity ?? null) || usages.dsh?.wallets.length || usages.dshProblem || usages.workbuddy || usages.relay?.accounts.length || usages.plugins?.length ? 1 : 0;
}

type UsageText = Translations["agent"]["usage"];

/** Percent of a window still left, as Codex shows it ("93% left"), whole. */
export function percentLeft(window: UsageWindow) {
  return Math.round(100 - window.used);
}

/** One window as the rings' card and screen readers give it: "5 小时 剩余 96%（已用 4%）· 2 小时 49 分后重置". */
export function windowSummary(label: string, window: UsageWindow, now: number, text: UsageText) {
  const reset = untilReset(window.resetsAt, now);
  return [text.left(label, percentLeft(window), Math.round(window.used)), reset && text.resetsIn(reset)].filter(Boolean).join(" · ");
}

/** The label of a window: 5 hours, 7 days, or its own name ("30d", a model). */
export function windowLabel(usage: AgentUsage, window: UsageWindow, text: UsageText) {
  return window === usage.fiveHour ? text.fiveHour : window === usage.sevenDay ? text.sevenDay : window.name;
}

/** Every window of an agent, rings first, as the lines of its card. */
export function quotaSummaries(usage: AgentUsage, now: number, text: UsageText) {
  const windows = [usage.fiveHour, usage.sevenDay, ...usage.models].filter((window): window is UsageWindow => window !== null);
  return windows.map((window) => windowSummary(windowLabel(usage, window, text), window, now, text));
}
