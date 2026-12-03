import type { AgentSessionGroup, AgentSessionSort, AgentSessionView } from "../appearance/types";
import type { AgentSessionSummary } from "./api";
import { arrangeSessions, isActivePhase } from "./sessionList.ts";

/** One child inside `.agent-sessions__list`: either a session row or a group heading. */
export type AgentListItemMeasure = {
  /** True for a session row (`data-session-key`), false for a group heading (`.agent-sessions__computer`). */
  isSession: boolean;
  /** Unscaled height in CSS pixels. */
  height: number;
};

// Keep in step with AgentSessionsPanel.css and AgentSessionCard.css.
const LIST_COMPACT_ROW_HEIGHT = 36;
const LIST_FULL_BASE_HEIGHT = 40; // padding-block (16) + heading (20) + main gap (4)
const LIST_LINE_HEIGHT = 19;
const GROUP_HEADING_PADDING = 8; // padding: 6px 10px 2px
const GROUP_HEADING_LINE_HEIGHT = 15; // 11px heading line-height
const VIEW_LAYOUT: Record<AgentSessionView, { rowHeight: number; gap: number }> = {
  list: { rowHeight: 78, gap: 2 },
  cards: { rowHeight: 62, gap: 6 },
  compact: { rowHeight: 34, gap: 4 },
};

/**
 * Total height of the leading list items needed to fit up to `maxRows` sessions, including any
 * group headings above or between them and excluding headings that belong to scrolled-off rows.
 */
export function measureVisibleAgentListHeight(
  items: readonly AgentListItemMeasure[],
  maxRows: number,
  gap: number,
): number {
  const limit = Math.max(0, Math.floor(maxRows));
  if (limit === 0) return 0;
  let total = 0;
  let shownItems = 0;
  let shownSessions = 0;
  for (const item of items) {
    if (shownSessions >= limit) break;
    if (shownItems > 0) total += gap;
    total += Math.max(0, item.height);
    shownItems += 1;
    if (item.isSession) shownSessions += 1;
  }
  return shownSessions > 0 ? total : 0;
}

function estimateListRowHeight(
  session: AgentSessionSummary,
  showActivity: boolean,
  fontScale: number,
): number {
  const active = isActivePhase(session.phase);
  const prompt = showActivity ? session.lastPrompt : null;
  const tool = showActivity ? session.currentTool : null;
  const hasMessage = Boolean(session.lastMessage);
  if (!active || (!hasMessage && !prompt && !tool)) {
    return LIST_COMPACT_ROW_HEIGHT;
  }
  const line = Math.ceil(LIST_LINE_HEIGHT * fontScale);
  if (prompt && (tool || hasMessage)) return LIST_FULL_BASE_HEIGHT + line * 2;
  if (tool || prompt) return LIST_FULL_BASE_HEIGHT + line;
  // Message-only rows wrap to 1 or 2 lines depending on length; DOM measurement refines this.
  const lines = (session.lastMessage?.length ?? 0) > 32 ? 2 : 1;
  return LIST_FULL_BASE_HEIGHT + line * lines;
}

export type EstimateAgentListHeightOptions = {
  maxRows: number;
  view?: AgentSessionView;
  sort?: AgentSessionSort;
  group?: AgentSessionGroup;
  showActivity?: boolean;
  fontScale?: number;
};

/**
 * Pure estimate of the Agent list's visible height before the DOM measures its actual row
 * heights: follows the same grouping, sorting and compact/expanded row rules as AgentSessionsPanel.
 */
export function estimateAgentListHeight(
  sessions: readonly AgentSessionSummary[],
  {
    maxRows,
    view = "list",
    sort = "recent",
    group = "computer",
    showActivity = true,
    fontScale = 1,
  }: EstimateAgentListHeightOptions,
): number {
  if (sessions.length === 0 || maxRows <= 0) return 0;
  const { rowHeight, gap } = VIEW_LAYOUT[view];
  const headingHeight = GROUP_HEADING_PADDING + Math.ceil(GROUP_HEADING_LINE_HEIGHT * fontScale);
  const groups = arrangeSessions([...sessions], sort, group);
  const items: AgentListItemMeasure[] = [];
  for (const entry of groups) {
    const hasHeading = group === "project" || (group === "computer" && (groups.length > 1 || entry.host !== null));
    if (hasHeading) items.push({ isSession: false, height: headingHeight });
    for (const session of entry.sessions) {
      const height = view === "list" ? estimateListRowHeight(session, showActivity, fontScale) : rowHeight;
      items.push({ isSession: true, height });
    }
  }
  return measureVisibleAgentListHeight(items, maxRows, gap);
}
