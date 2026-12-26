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
// The landing page shares the local disk grid: two 84px cards per row and no
// header row, since the sub-feature tab already names the page and shows the count.
const HOME_CARD_ROW = 84;
const HOME_HINT = 20;
const HOME_MAX_DEVICES = 4;
// Same four-line card text as the local disk grid, so the same font growth applies.
const FONT_GROWTH_PER_SCALE = 130;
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
  fontScale = 1,
): number {
  if (asking) {
    const base = CHROME + PANEL_PADDING + HEAD + DEVICE_CARD + QUESTION + ACTIONS + 30;
    return Math.min(480, base + (snoozeOpen ? SNOOZE_OPEN : 0));
  }
  if (home) {
    const devices = Math.min(Math.max(rows, 1), HOME_MAX_DEVICES);
    const gridRows = Math.ceil(devices / 2);
    // The landing page now has the same action row as the local disk grid.
    // Extra bottom slack keeps the hint line clear of the island's rounded edge.
    return Math.min(520, CHROME + PANEL_PADDING + gridRows * HOME_CARD_ROW + HOME_HINT + ACTIONS + 40
      + Math.round(Math.max(0, fontScale - 1) * FONT_GROWTH_PER_SCALE));
  }
  return Math.min(560, CHROME + PANEL_PADDING + HEAD + TOOLBAR + fileAreaHeight(rows, view) + ACTIONS + 20);
}
