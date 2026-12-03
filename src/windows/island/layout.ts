import type { TodoItem } from "../../features/todos/types";
import type { AgentSessionView } from "../../features/appearance/types";
import { COLLAPSED_WIDTH } from "../../features/appearance/settingsLimits.ts";
import { getTodoTitleLineCount } from "../../utils/text.ts";

/** Automatic width: the saved lower and upper limit default to these (settingsDefaults.ts). */
export const AUTO_WIDTH_DEFAULT = { min: 280, max: COLLAPSED_WIDTH.default } as const;
// The todo page with two rows: the island's padding, header and gap (86), the notebook's padding
// (24), its tab row (22), the add field (32), two gaps (16) and two rows (70), and 8 to spare
// (TodoNotebook.css, TodoListItem.css). Keep in step.
export const BASE_EXPANDED_ISLAND_HEIGHT = 258;
/** The daily note: a row taller than the list, for a few lines of writing. */
export const DAILY_NOTE_EXPANDED_ISLAND_HEIGHT = 296;
export const TODO_ARCHIVE_EXPANDED_ISLAND_HEIGHT = 352;
/**
 * The todo calendar fits a six-week month beside the day's list. Allow for the island chrome,
 * notebook padding and view switch above the calendar grid and its month controls.
 */
export const TODO_CALENDAR_EXPANDED_ISLAND_HEIGHT = 424;
// Room below the new-task field for a six-week date picker, plus the panel's bottom inset.
export const TODO_DATE_PICKER_EXPANDED_ISLAND_HEIGHT = 440;
export const MUSIC_EXPANDED_ISLAND_HEIGHT = 320;
// The vinyl style needs more height for a record of a useful size above the full-width transport.
export const MUSIC_VINYL_EXPANDED_ISLAND_HEIGHT = 380;
// Expanded island around an empty clipboard list: island padding, header and gap (86),
// then the panel's padding (34), title (30), tabs with search (32), and two gaps (20).
const CLIPBOARD_CHROME_HEIGHT = 202;
// One history row (44, ClipboardHistoryItemRow.css) plus the gap below it.
const CLIPBOARD_ROW_PITCH = 50;
const CLIPBOARD_ROW_GAP = 6;
// One single-line row (32) and the gap below it (6).
export const TODO_ROW_HEIGHT = 38;
export const TODO_GROW_START_ROWS = 2;
// Widest nudge allowed when aligning; covers the 1.25x and 1.75x display scales.
const MAX_ALIGNMENT_NUDGE = 4;

/**
 * The stage centres the island, so an odd width leaves it on a half pixel. The
 * compositor draws it there while the collapse animation runs and snaps it to
 * a whole device pixel when the animation ends, which shows as a jump. This
 * picks the nearest width whose centred left edge is a whole device pixel.
 */
export function alignCollapsedIslandWidth(
  width: number,
  stageWidth: number,
  devicePixelRatio: number,
  min: number = COLLAPSED_WIDTH.min,
  max: number = COLLAPSED_WIDTH.max,
) {
  const isAligned = (candidate: number) => {
    const left = ((stageWidth - candidate) / 2) * devicePixelRatio;
    return Math.abs(left - Math.round(left)) < 0.001;
  };

  for (let nudge = 0; nudge <= MAX_ALIGNMENT_NUDGE; nudge++) {
    for (const candidate of [width - nudge, width + nudge]) {
      if (
        candidate >= min &&
        candidate <= max &&
        isAligned(candidate)
      ) {
        return candidate;
      }
    }
  }

  return width;
}

/** Todo rows the expanded panel grows to before the list scrolls, within the tallest panel allowed. */
export function getTodoScrollStartRows(maxPanelHeight: number) {
  return (
    TODO_GROW_START_ROWS +
    Math.max(0, Math.floor((maxPanelHeight - BASE_EXPANDED_ISLAND_HEIGHT) / TODO_ROW_HEIGHT))
  );
}

export function getTodoVisualRows(todoList: TodoItem[]) {
  return todoList.reduce(
    (total, todo) => total + getTodoTitleLineCount(todo.title),
    0,
  );
}

// Expanded island around an empty Agent session list: island padding, header and gap (86), less
// the bottom padding (20) the list runs on through, then the list's top padding (4) and room
// below the last row (8). Keep in step with AgentSessionsPanel.css.
const AGENT_PAGE_CHROME_HEIGHT = 78;
// Empty state (.agent-sessions__empty): min-height 118px in AgentSessionsPanel.css.
const AGENT_EMPTY_HEIGHT = 118;
// Each view's row and the gap below it: the tallest flat row (78, a two-line reply in
// AgentSessionsPanel.css; shorter replies and folded rows leave room for more sessions), a card
// (62) or a compact row (34) in AgentSessionCard.css. Keep in step with those files.
const AGENT_ROWS: Record<AgentSessionView, { height: number; gap: number }> = {
  list: { height: 78, gap: 2 },
  cards: { height: 62, gap: 6 },
  compact: { height: 34, gap: 4 },
};
// The quota row above the list: 24 plus 6 below it (AgentQuotaRings.css).
const AGENT_USAGE_HEIGHT = 30;

/**
 * Expanded height for the Agent page: fits up to `maxRows` sessions (shrinking to `sessionCount`
 * when fewer are listed, or to the empty state when none are), shown as `view`, below `usageLines`
 * usage lines (true: one). When `measuredListHeight` is given (actual DOM height or a per-session
 * estimate of the visible rows and their group headings), the island follows it directly instead
 * of assuming every list row is two lines tall.
 */
export function getAgentPageExpandedHeight(
  maxRows: number,
  usageLines: number | boolean = 0,
  view: AgentSessionView = "list",
  fontScale = 1,
  sessionCount?: number,
  measuredListHeight?: number | null,
) {
  const usageHeight = Number(usageLines) * AGENT_USAGE_HEIGHT;
  const visibleRows = Math.max(0, sessionCount === undefined ? maxRows : Math.min(sessionCount, maxRows));
  if (visibleRows === 0) {
    return AGENT_PAGE_CHROME_HEIGHT + usageHeight + AGENT_EMPTY_HEIGHT;
  }
  if (typeof measuredListHeight === "number" && Number.isFinite(measuredListHeight) && measuredListHeight > 0) {
    return AGENT_PAGE_CHROME_HEIGHT + usageHeight + Math.ceil(measuredListHeight);
  }
  const { height, gap } = AGENT_ROWS[view];
  // List rows can have a title and two lines of reply. Reserve the extra leading for larger text.
  const textGrowth = view === "list" ? Math.ceil(60 * Math.max(0, fontScale - 1)) : 0;
  return AGENT_PAGE_CHROME_HEIGHT + usageHeight + visibleRows * (height + gap + textGrowth) - gap;
}

/** Expanded height around an alert's one-session card, whose row measured `rowHeight`. */
export function getAgentAlertExpandedHeight(rowHeight: number) {
  return AGENT_PAGE_CHROME_HEIGHT + rowHeight;
}

/** Expanded height that fits exactly `rows` clipboard history rows. */
export function getClipboardExpandedHeight(rows: number) {
  return CLIPBOARD_CHROME_HEIGHT + rows * CLIPBOARD_ROW_PITCH - CLIPBOARD_ROW_GAP;
}
