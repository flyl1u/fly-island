import type { ExternalView } from "./types.ts";

const CHROME = 86;
const PANEL_PADDING = 34;
const HEAD = 26;
const DEVICE_CARD = 62;
const QUESTION = 24;
const ACTIONS = 34;
const TOOLBAR = 34;
const ROW = 34;
const MAX_ROWS = 20;
const EMPTY = 104;
// The expanded delay picker adds a label, a two-row chip wrap and a confirm button.
const SNOOZE_OPEN = 132;
// One volume card on the landing page, and the hint line under them.
const HOME_ROW = 40;
const HOME_HINT = 20;
const HOME_MAX_ROWS = 4;
// The icon grid is five tiles wide; one tile is the 36px glyph, a two-line name and its padding.
const ICON_COLUMNS = 5;
const ICON_TILE = 76;

/**
 * How many lines of the file area a page needs.
 *
 * The icon grid shows five items per row, so eight selected rows are two lines;
 * counting them as eight would leave the island twice as tall as its content.
 */
function fileAreaHeight(rows: number, view: ExternalView): number {
  if (rows <= 0) return EMPTY;
  const visible = Math.min(rows, MAX_ROWS);
  return view === "icons"
    ? Math.ceil(visible / ICON_COLUMNS) * ICON_TILE + 8
    : visible * ROW + 12;
}

/** Island height for the External Storage page: a question card, a volume list or a file list. */
export function getExternalStorageIslandHeight(
  rows: number,
  asking: boolean,
  snoozeOpen = false,
  home = false,
  view: ExternalView = "list",
): number {
  if (asking) {
    const base = CHROME + PANEL_PADDING + HEAD + DEVICE_CARD + QUESTION + ACTIONS + 30;
    return Math.min(480, base + (snoozeOpen ? SNOOZE_OPEN : 0));
  }
  if (home) {
    const visible = Math.min(Math.max(rows, 1), HOME_MAX_ROWS);
    return Math.min(520, CHROME + PANEL_PADDING + HEAD + visible * HOME_ROW + HOME_HINT + 24);
  }
  return Math.min(560, CHROME + PANEL_PADDING + HEAD + TOOLBAR + fileAreaHeight(rows, view) + ACTIONS + 20);
}
