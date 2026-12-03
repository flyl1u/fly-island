import type { LyricLine } from "./lrc";

export type LyricRowKind = "current" | "side" | "translation";

export type LyricRow = {
  /** Index of the lyric line the row belongs to (may be outside `lines` for blank padding rows). */
  at: number;
  /** Vertical slot relative to the current line (0 is the middle). */
  slot: number;
  kind: LyricRowKind;
  /** Mounted beyond the visible edge, so it can slide in or out with the others. */
  offscreen: boolean;
};

/**
 * The rows a lyrics view keeps mounted around line `index`, in DOM order (line order, a line's
 * translation right after it), so React never reorders nodes and every row slides between slots.
 * `reach` is the outermost slot: rows at `reach` stay mounted but hidden, one past each visible
 * edge. A current line's translation takes the slot under it; the previous line's translation
 * waits hidden at the middle and the next line's below the edge, so both fade rather than pop.
 */
export function lyricRows(lines: LyricLine[], index: number, reach: number): LyricRow[] {
  const rows: LyricRow[] = [];
  const hidden = (slot: number) => Math.abs(slot) >= reach;
  for (let distance = reach; distance >= 1; distance -= 1) {
    rows.push({ at: index - distance, slot: -distance, kind: "side", offscreen: hidden(-distance) });
    if (distance === 1 && lines[index - 1]?.translation) {
      rows.push({ at: index - 1, slot: 0, kind: "translation", offscreen: true });
    }
  }
  rows.push({ at: index, slot: 0, kind: "current", offscreen: false });
  let slot = 1;
  if (lines[index]?.translation) {
    rows.push({ at: index, slot, kind: "translation", offscreen: hidden(slot) });
    slot += 1;
  }
  for (let at = index + 1; slot <= reach; at += 1) {
    rows.push({ at, slot, kind: "side", offscreen: hidden(slot) });
    slot += 1;
    if (at === index + 1 && lines[at]?.translation) {
      rows.push({ at, slot: Math.min(slot, reach), kind: "translation", offscreen: true });
      slot += 1;
    }
  }
  return rows;
}
