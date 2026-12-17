// Quick links' island page (QuickLinksIslandPanel.css): the island's padding, header and gap (86)
// around the search field, the 5-column icon grid, the centred pill tabs, the hint line and an
// optional edit panel. Keep in step with the stylesheet. Rows are rounded up from five tiles per row.

import { QUICK_LINKS_PER_ROW, QUICK_LINKS_VISIBLE_ROWS } from "./quickLinks.ts";

const ISLAND_CHROME = 86;
const PAGE_PADDING = 26;
const SEARCH = 34;
const SEARCH_GAP = 10;
/** Padding of the framed plate around the icon grid (10px on both sides). */
const GROUP_FRAME = 20;
/** One tile: 48px icon, 4px gap, 14px name line. */
const TILE = 66;
/** Row gap between tiles, wider than the old 8px so rows breathe. */
const ROW_GAP = 14;
const TAB_BAR = 24;
const TAB_GAP = 10;
const HINT_GAP = 10;
const HINT_LINE = 14;
const ERROR_EXTRA = 26;
/** Fallback before the open editor has reported its real height. */
const EDIT_PANEL = 360;

/**
 * Number of grid rows for `count` links plus the add tile, five tiles per row. An empty tab
 * still holds the one add tile, so it stays one row tall just like a single-row tab.
 */
export function quickLinksGridRows(count: number): number {
  return Math.ceil((count + 1) / QUICK_LINKS_PER_ROW);
}

/**
 * The island's height around a quick-links page with `count` links; grids past three rows scroll.
 * While editing, the open form reports its measured height so the page grows with whatever it
 * shows (letter modes, an upload error) instead of clipping into a scrollbar.
 */
export function getQuickLinksIslandHeight(count: number, hasError = false, editing = false, editorHeight?: number | null) {
  if (editing) {
    const form = editorHeight && editorHeight > 0 ? editorHeight : EDIT_PANEL;
    return ISLAND_CHROME + PAGE_PADDING + form;
  }
  const rows = Math.min(quickLinksGridRows(count), QUICK_LINKS_VISIBLE_ROWS);
  const grid = GROUP_FRAME + rows * TILE + (rows - 1) * ROW_GAP;
  const search = SEARCH + SEARCH_GAP;
  return ISLAND_CHROME + PAGE_PADDING + search + grid + TAB_GAP + TAB_BAR
    + HINT_GAP + HINT_LINE + (hasError ? ERROR_EXTRA : 0);
}
