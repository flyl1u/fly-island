import { messagePanelHeight, type MessageSource as MessageView } from "../../features/messages/messagePreview.ts";
import type { TodoItem, TodoPageMode } from "../../features/todos/types";
import { BASE_EXPANDED_ISLAND_HEIGHT, DAILY_NOTE_EXPANDED_ISLAND_HEIGHT, MUSIC_EXPANDED_ISLAND_HEIGHT, MUSIC_VINYL_EXPANDED_ISLAND_HEIGHT, TODO_ARCHIVE_EXPANDED_ISLAND_HEIGHT, TODO_CALENDAR_EXPANDED_ISLAND_HEIGHT, TODO_GROW_START_ROWS, TODO_ROW_HEIGHT, getAgentAlertExpandedHeight, getAgentPageExpandedHeight, getClipboardExpandedHeight, getTodoScrollStartRows, getTodoVisualRows } from "./layout.ts";
import type { AgentSessionGroup, AgentSessionSort, AgentSessionView } from "../../features/appearance/types";
import type { AgentSessionSummary } from "../../features/agent-status/api";
import { estimateAgentListHeight } from "../../features/agent-status/listHeight.ts";
import { getEyeCareIslandHeight } from "../../features/eye-care/islandHeight.ts";
import { getExternalStorageIslandHeight } from "../../features/external-storage/islandHeight.ts";
import { getLocalDiskIslandHeight } from "../../features/local-disk/islandHeight.ts";
import { getQuickLinksIslandHeight } from "../../features/quick-links/islandHeight.ts";
import { getShelfLayout } from "../../features/file-shelf/fileShelf.ts";
import type { IslandPage } from "./types";
import type { PluginPageInfo } from "./features";

// The shelf page fits what it holds (FileShelfPanel.css, FileShelfItem.css, FileShelfBar.css):
// the island's padding, header and gap (86) around the panel's padding (22); then one 118px row
// of tiles for up to four files, or rows of 44px 6px apart in two columns, five rows at most
// before it scrolls, with the 8px gap and 28px line under the rows (one row of tiles has no line:
// Clear floats in the panel's corner). Empty, a 136px space for the fanned files and their two
// lines. Keep in step.
const SHELF_ISLAND_CHROME = 86;
const SHELF_PANEL_PADDING = 22;
const SHELF_TILE_ROW = 118;
const SHELF_ROW_PITCH = 50;
const SHELF_MAX_ROWS = 5;
const SHELF_BAR = 36;
const SHELF_EMPTY = 136;

/** The island's height around the shelf page holding `items` entries. */
export function getShelfExpandedHeight(items: number) {
  const layout = getShelfLayout(items);
  const content = layout === "empty"
    ? SHELF_EMPTY
    : layout === "rows" ? Math.min(SHELF_MAX_ROWS, Math.ceil(items / 2)) * SHELF_ROW_PITCH - 6 + SHELF_BAR : SHELF_TILE_ROW;
  return SHELF_ISLAND_CHROME + SHELF_PANEL_PADDING + content;
}
// Header, direction bar, a few lines of source, the result and the action row.
const TRANSLATION_EXPANDED_ISLAND_HEIGHT = 420;
// The weather page (ForecastPanel.css): the island's chrome (86) around the borderless current
// block (77: the 38px headline with its trend pill, a 10px gap, the 17px what-to-wear line and
// 12px of padding), the hairline + 6px scroll inset (7), plus 37px per listed day; past the panel
// limit it scrolls.
const FORECAST_CHROME = 86;
const FORECAST_NOW = 77;
const FORECAST_LIST_CHROME = 7;
const FORECAST_DAY = 37;
/** The island's height around the weather page listing `days` days; larger text grows every line. */
export function getForecastExpandedHeight(days: number, fontScale = 1) {
  const growth = Math.max(0, fontScale - 1);
  return FORECAST_CHROME + FORECAST_NOW + (days > 0 ? FORECAST_LIST_CHROME : 0)
    + Math.round(growth * 110) + Math.max(0, days) * (FORECAST_DAY + Math.round(growth * 12));
}
// The world clock page (WorldClockPanel.css): island chrome (86) around the local-time hero (48),
// hairline + top padding (9), then either the empty prompt (104) or up to 5 compact rows (52px each,
// 4px apart, plus 4px breathing space).
const WORLD_CLOCK_CHROME = 86;
const WORLD_CLOCK_HERO = 48;
const WORLD_CLOCK_LIST_CHROME = 9;
const WORLD_CLOCK_EMPTY = 104;
const WORLD_CLOCK_ROW = 52;
const WORLD_CLOCK_ROW_GAP = 4;
/** The island's height around the world clock page listing `count` (0–5) time zones. */
export function getWorldClockExpandedHeight(count: number, fontScale = 1) {
  const growth = Math.max(0, fontScale - 1);
  const clamped = Math.max(0, Math.min(5, Math.floor(count)));
  const body = clamped === 0
    ? WORLD_CLOCK_EMPTY + Math.round(growth * 24)
    : clamped * (WORLD_CLOCK_ROW + Math.round(growth * 14)) + (clamped - 1) * WORLD_CLOCK_ROW_GAP + 4;
  return WORLD_CLOCK_CHROME + WORLD_CLOCK_HERO + Math.round(growth * 48) + WORLD_CLOCK_LIST_CHROME + body;
}
// Settings fit their open page (useSettingsPageHeight): the island's padding, header and gap
// around it, between a floor that keeps short pages from looking cramped and about the tallest
// island the window allows, past which the page scrolls. The fallback before the first measure.
const SETTINGS_CHROME_HEIGHT = 86;
const MIN_SETTINGS_EXPANDED_ISLAND_HEIGHT = 340;
const MAX_SETTINGS_EXPANDED_ISLAND_HEIGHT = 560;
const DEFAULT_SETTINGS_EXPANDED_ISLAND_HEIGHT = 440;

/** The island's height around a settings page whose content measured `contentHeight` (null: not yet). */
export function getSettingsExpandedHeight(contentHeight: number | null) {
  if (contentHeight === null) return DEFAULT_SETTINGS_EXPANDED_ISLAND_HEIGHT;
  return Math.min(MAX_SETTINGS_EXPANDED_ISLAND_HEIGHT, Math.max(MIN_SETTINGS_EXPANDED_ISLAND_HEIGHT, contentHeight + SETTINGS_CHROME_HEIGHT));
}

// A plugin's page (PluginPanel.css): the island's padding, header and gap (86) around the
// panel's padding (34, plus 10 after the head); its headline and note (39), 58px per row 6px
// apart, and the action row (28) with the 10px gap above it. An empty page keeps room for its
// line. Keep in step with the stylesheet.
const PLUGIN_ISLAND_CHROME = 86;
const PLUGIN_PANEL_PADDING = 34;
const PLUGIN_HEAD = 39;
const PLUGIN_GAP = 10;
const PLUGIN_ROW = 58;
const PLUGIN_ROW_GAP = 6;
const PLUGIN_ACTIONS = 28;
const PLUGIN_EMPTY = 120;

/** The island's height around a plugin page showing `rows` entries and its buttons. */
export function getPluginExpandedHeight(rows: number, actions: number) {
  const list = rows > 0 ? rows * PLUGIN_ROW + (rows - 1) * PLUGIN_ROW_GAP : PLUGIN_EMPTY;
  const actionRow = actions > 0 ? PLUGIN_GAP + PLUGIN_ACTIONS : 0;
  return PLUGIN_ISLAND_CHROME + PLUGIN_PANEL_PADDING + PLUGIN_HEAD + PLUGIN_GAP + list + actionRow;
}

type ExpandedHeightInput = {
  page: IslandPage;
  todoPageMode: TodoPageMode;
  todos: TodoItem[];
  /** Actual row heights, including the inline duration picker and time-up actions. */
  todoListHeight?: number | null;
  hasMediaCommandError: boolean;
  messageSource: MessageView;
  isReadingMail: boolean;
  maxPanelHeight: number;
  clipboardVisibleRows: number;
  /** Rows the todo list shows before it scrolls (Settings → Todos). */
  todoVisibleRows?: number;
  agentVisibleRows: number;
  /** Sessions actually listed on the Agent page; height shrinks when fewer than `agentVisibleRows`. */
  agentSessionCount?: number;
  /** Listed Agent sessions for estimating visible row + group heading heights before DOM measurement. */
  agentSessions?: readonly AgentSessionSummary[];
  /** How the Agent page shows sessions (Settings); each view has its own row height. */
  agentSessionView?: AgentSessionView;
  agentSessionSort?: AgentSessionSort;
  agentSessionGroup?: AgentSessionGroup;
  agentShowActivity?: boolean;
  /** Actual measured height of up to `agentVisibleRows` sessions and their group headings, or null before measured. */
  agentListHeight?: number | null;
  fontScale?: number;
  /** How many usage lines (Claude, Codex) sit above the Agent page's rows. */
  agentUsageLines: number;
  /** An alert's one-session card instead: the height its row measured, without the usage line. */
  agentAlertRowHeight?: number;
  /** The height the open settings page needs, or null before it is measured. */
  settingsContentHeight?: number | null;
  /** Entries on the file shelf; its page fits their rows of tiles. */
  shelfItems?: number;
  /** The open plugin page's entries, buttons and whether it carries a note line; its page fits them. */
  pluginPanel?: Pick<PluginPageInfo, "rows" | "actions" | "note" | "snooze" | "home" | "icons" | "editing" | "editorHeight" | "diskTab" | "localDiskFold">;
  showBatteryHistory?: boolean;
  /** The music page shows a song in its vinyl style. */
  vinylMusic?: boolean;
  /** Days the weather page lists; its page fits them. */
  forecastDays?: number;
  /** Time zones listed on the world clock page (0–5); its page fits them. */
  worldClockCount?: number;
};

/**
 * Height of the expanded island for the open page. The todo page grows with its
 * rows, and the todo, shelf and message pages stop at the panel height limit;
 * the clipboard and Agent pages show the row counts set for them, and the music and archive
 * layouts keep their fixed heights.
 */
export function getExpandedIslandHeight({
  page,
  todoPageMode,
  todos,
  todoListHeight = null,
  hasMediaCommandError,
  messageSource,
  isReadingMail,
  maxPanelHeight,
  clipboardVisibleRows,
  todoVisibleRows = 8,
  agentVisibleRows,
  agentSessionCount,
  agentSessions,
  agentSessionView = "list",
  agentSessionSort = "recent",
  agentSessionGroup = "computer",
  agentShowActivity = true,
  agentListHeight = null,
  fontScale = 1,
  agentUsageLines,
  agentAlertRowHeight,
  settingsContentHeight = null,
  shelfItems = 0,
  pluginPanel,
  showBatteryHistory = false,
  vinylMusic = false,
  forecastDays = 0,
  worldClockCount = 0,
}: ExpandedHeightInput) {
  // The upcoming list and calendar each scroll inside their fixed height.
  const isTodoArchivePage =
    page === "todo" &&
    todoPageMode === "upcoming";
  const visibleTodoRows = Math.min(
    Math.max(
      todoPageMode === "daily" || isTodoArchivePage || todoPageMode === "calendar"
        ? TODO_GROW_START_ROWS
        : getTodoVisualRows(todos),
      1,
    ),
    getTodoScrollStartRows(maxPanelHeight),
    todoVisibleRows,
  );
  // The tallest the plain todo list grows: its visible rows, within the panel height limit.
  const todoListMax = Math.min(maxPanelHeight, BASE_EXPANDED_ISLAND_HEIGHT + Math.max(0, todoVisibleRows - TODO_GROW_START_ROWS) * TODO_ROW_HEIGHT);

  return page === "settings"
    ? getSettingsExpandedHeight(settingsContentHeight)
    : page === "todo"
    ? todoPageMode === "calendar"
      ? Math.min(TODO_CALENDAR_EXPANDED_ISLAND_HEIGHT, maxPanelHeight)
      : isTodoArchivePage
      ? TODO_ARCHIVE_EXPANDED_ISLAND_HEIGHT
      : todoPageMode === "daily"
        ? DAILY_NOTE_EXPANDED_ISLAND_HEIGHT
      : Math.min(todoListMax, BASE_EXPANDED_ISLAND_HEIGHT + (todoListHeight === null
        ? Math.max(0, visibleTodoRows - TODO_GROW_START_ROWS) * TODO_ROW_HEIGHT
        : Math.max(0, todoListHeight - (TODO_GROW_START_ROWS * TODO_ROW_HEIGHT - 6))))
    : page === "music"
      ? (vinylMusic ? MUSIC_VINYL_EXPANDED_ISLAND_HEIGHT : MUSIC_EXPANDED_ISLAND_HEIGHT) + (hasMediaCommandError ? 24 : 0)
      : page === "shelf"
        ? Math.min(getShelfExpandedHeight(shelfItems), maxPanelHeight)
      : page === "battery"
        // The summary, bar and stats (104px), plus the chart (120px); text grows with the font size.
        ? (showBatteryHistory ? 312 : 192) + Math.round(Math.max(0, fontScale - 1) * (showBatteryHistory ? 90 : 70))
      : page === "forecast"
        ? Math.min(getForecastExpandedHeight(forecastDays, fontScale), maxPanelHeight)
      : page === "worldClock"
        ? Math.min(getWorldClockExpandedHeight(worldClockCount, fontScale), maxPanelHeight)
      : page === "translation"
        ? Math.min(TRANSLATION_EXPANDED_ISLAND_HEIGHT, maxPanelHeight)
      : page === "agents"
        ? agentAlertRowHeight !== undefined
          ? getAgentAlertExpandedHeight(agentAlertRowHeight)
          : getAgentPageExpandedHeight(
              agentVisibleRows,
              agentUsageLines,
              agentSessionView,
              fontScale,
              agentSessionCount ?? agentSessions?.length,
              agentListHeight ?? (agentSessions
                ? estimateAgentListHeight(agentSessions, {
                    maxRows: agentVisibleRows,
                    view: agentSessionView,
                    sort: agentSessionSort,
                    group: agentSessionGroup,
                    showActivity: agentShowActivity,
                    fontScale,
                  })
                : null),
            )
      : page === "clipboard"
        ? getClipboardExpandedHeight(clipboardVisibleRows)
        : page === "plugin:device-battery" || page === "plugin:wireless-battery" ? Math.min(420, maxPanelHeight)
        : page === "plugin:eye-care"
          ? Math.min(getEyeCareIslandHeight(pluginPanel?.rows ?? 0, pluginPanel?.actions ?? 0, pluginPanel?.note ?? false), maxPanelHeight)
        : page === "plugin:externalStorage"
          ? pluginPanel?.diskTab === "local"
            ? Math.min(getLocalDiskIslandHeight(
                pluginPanel?.rows ?? 0,
                pluginPanel?.home !== true,
                pluginPanel?.icons ? "icons" : "list",
                pluginPanel?.localDiskFold ?? false,
                fontScale,
              ), maxPanelHeight)
            : Math.min(getExternalStorageIslandHeight(
                pluginPanel?.rows ?? 0,
                pluginPanel?.note ?? false,
                pluginPanel?.snooze ?? false,
                pluginPanel?.home ?? false,
                pluginPanel?.icons ? "icons" : "list",
                fontScale,
              ) + 28, maxPanelHeight)
        : page === "plugin:quickLinks"
          // The editor fits its measured form within the available panel height; when the form
          // is taller than that, the edit wrapper scrolls inside the island instead of clipping.
          ? Math.min(
              getQuickLinksIslandHeight(
                pluginPanel?.rows ?? 0, false, pluginPanel?.editing === true, pluginPanel?.editorHeight,
              ),
              maxPanelHeight,
            )
        : page.startsWith("plugin:")
          ? Math.min(getPluginExpandedHeight(pluginPanel?.rows ?? 0, pluginPanel?.actions ?? 0), maxPanelHeight)
          : Math.min(messagePanelHeight(messageSource, isReadingMail), maxPanelHeight);
}
