import type { ExternalView } from "../external-storage/types.ts";

// Mirrors DiskManagementPanel.css (34px tabs) and the shared ext-storage panel metrics.
const CHROME = 86;
const TABS = 34;
const PANEL_PADDING = 34;
const HEAD = 26;
const TOOLBAR = 34;
const ACTIONS = 34;
const ROW = 34;
const ICON_TILE = 76;
// Two drives per row, two rows before folding; one card plus its grid gap.
const HOME_ROW = 84;
const HOME_PRIMARY_LIMIT = 4;
const HOME_FOLD = 32;
const HOME_MORE_MAX = 192;
const HOME_HINT = 28;

// The landing page's text grows with the island font scale: ~11 lines of the
// panel's 12px text produce ~130px of extra height at scale 2. Measured against
// the real stylesheet: the natural panel is 289px at 100%, 316px at 120%.
const FONT_GROWTH_PER_SCALE = 130;

/** Island height for the local disk sub-feature: a 2-column drive grid or a file list. */
export function getLocalDiskIslandHeight(
  rows: number,
  browsing: boolean,
  view: ExternalView = "list",
  drivesExpanded = false,
  fontScale = 1,
): number {
  if (!browsing) {
    const drives = Math.max(rows, 1);
    const primaryRows = Math.ceil(Math.min(drives, HOME_PRIMARY_LIMIT) / 2);
    const rest = Math.max(0, drives - HOME_PRIMARY_LIMIT);
    const fold = rest > 0 ? HOME_FOLD : 0;
    const more = drivesExpanded && rest > 0
      ? Math.min(HOME_MORE_MAX, Math.ceil(rest / 2) * HOME_ROW + 8)
      : 0;
    // No header row on the landing page: the tab above owns the name and count.
    // Extra bottom slack keeps the hint line clear of the island's rounded edge.
    return Math.min(560, CHROME + TABS + PANEL_PADDING
      + primaryRows * HOME_ROW + fold + more + HOME_HINT + ACTIONS + 40
      + Math.round(Math.max(0, fontScale - 1) * FONT_GROWTH_PER_SCALE));
  }
  const fileArea = view === "icons"
    ? Math.ceil(Math.min(rows, 20) / 5) * ICON_TILE + 8
    : Math.min(rows, 20) * ROW + 12;
  return Math.min(560, CHROME + TABS + PANEL_PADDING + HEAD + TOOLBAR + fileArea + ACTIONS + 20);
}
