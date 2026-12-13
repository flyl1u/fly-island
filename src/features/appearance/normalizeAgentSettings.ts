// Reading saved settings, part 2 (normalizeSettings in settings.ts): the Agent page and its alerts.
import { clamp } from "../../utils/number.ts";
import { DEFAULT_SETTINGS } from "./settingsDefaults.ts";
import { AGENT_QUOTA_SOURCES, AGENT_SESSION_GROUPS, AGENT_SESSION_SORTS, MAX_AGENT_VISIBLE_ROWS, MIN_AGENT_VISIBLE_ROWS, oneOf } from "./settingsLimits.ts";
import type { IslandSettings, LegacyIslandSettings } from "./types";

/** The Agent page's height, order and headings, and which session events open it. */
export function normalizeAgentSettings(settings: LegacyIslandSettings | null | undefined) {
  const agentShowClaudeCode = settings?.agentShowClaudeCode !== false;
  const agentShowCodex = settings?.agentShowCodex !== false;
  const agentShowDsh = settings?.agentShowDsh !== false;
  const agentShowWorkbuddy = settings?.agentShowWorkbuddy !== false;
  const quotaSources = settings?.agentQuotaSources;
  const visibleRows = settings?.agentVisibleRows;
  // Settings saved before Antigravity had neither a source switch nor a quota checkbox.
  const addAntigravityRing = settings?.agentShowAntigravity === undefined && Array.isArray(quotaSources) && quotaSources.length > 0;
  return {
    agentShowClaudeCode,
    agentShowCodex,
    agentShowDsh,
    agentShowWorkbuddy,
    agentShowCursor: settings?.agentShowCursor !== false,
    agentShowKimiCode: settings?.agentShowKimiCode !== false,
    agentShowCodeBuddy: settings?.agentShowCodeBuddy !== false,
    agentShowHermes: settings?.agentShowHermes !== false,
    agentShowZcode: settings?.agentShowZcode !== false,
    agentShowAntigravity: settings?.agentShowAntigravity !== false,
    agentShowRelay: settings?.agentShowRelay !== false,
    agentQuotaSources: Array.isArray(quotaSources)
      ? AGENT_QUOTA_SOURCES.filter((source) => quotaSources.includes(source) || (addAntigravityRing && source === "antigravity"))
      : AGENT_QUOTA_SOURCES.filter((source) => ({ claudeCode: agentShowClaudeCode, codex: agentShowCodex, dsh: agentShowDsh, workbuddy: agentShowWorkbuddy, kimiCode: true, zcode: true, antigravity: true, relay: true })[source]),
    agentShowMinimaxQuota: settings?.agentShowMinimaxQuota !== false,
    agentVisibleRows: typeof visibleRows === "number" && Number.isFinite(visibleRows)
      ? clamp(Math.round(visibleRows), MIN_AGENT_VISIBLE_ROWS, MAX_AGENT_VISIBLE_ROWS)
      : DEFAULT_SETTINGS.agentVisibleRows,
    agentSessionSort: oneOf(AGENT_SESSION_SORTS, settings?.agentSessionSort, DEFAULT_SETTINGS.agentSessionSort),
    agentSessionGroup: oneOf(AGENT_SESSION_GROUPS, settings?.agentSessionGroup, DEFAULT_SETTINGS.agentSessionGroup),
    agentAlertCompleted: settings?.agentAlertCompleted !== false,
    agentAlertWaiting: settings?.agentAlertWaiting !== false,
  } satisfies Partial<IslandSettings>;
}
