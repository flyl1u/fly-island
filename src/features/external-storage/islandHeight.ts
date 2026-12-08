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

/** Island height for the External Storage page: a question card, a volume list or a file list. */
export function getExternalStorageIslandHeight(
  rows: number,
  asking: boolean,
  snoozeOpen = false,
  home = false,
): number {
  if (asking) {
    const base = CHROME + PANEL_PADDING + HEAD + DEVICE_CARD + QUESTION + ACTIONS + 30;
    return Math.min(480, base + (snoozeOpen ? SNOOZE_OPEN : 0));
  }
  if (home) {
    const visible = Math.min(Math.max(rows, 1), HOME_MAX_ROWS);
    return Math.min(520, CHROME + PANEL_PADDING + HEAD + visible * HOME_ROW + HOME_HINT + 24);
  }
  const list = rows > 0 ? Math.min(rows, MAX_ROWS) * ROW + 12 : EMPTY;
  return Math.min(560, CHROME + PANEL_PADDING + HEAD + TOOLBAR + list + ACTIONS + 20);
}
