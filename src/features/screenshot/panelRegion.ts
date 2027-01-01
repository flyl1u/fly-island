// Panel boundary detection on the frozen frame for owner-drawn apps (browsers, WPF) whose
// controls are not child HWNDs, plus nested hover candidate ordering.
// Line-detection approach adapted from DefuSnap `WindowTargets.cs` (MIT License,
// Copyright (c) 2026 a1010779477 and DefuSnap contributors).

import type { ScreenRect } from "./api";
import type { Point } from "./annotations";

const contains = (rect: ScreenRect, point: Point) =>
  point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height;

function nearEqual(a: ScreenRect, b: ScreenRect): boolean {
  return Math.abs(a.x - b.x) <= 2 && Math.abs(a.y - b.y) <= 2
    && Math.abs(a.width - b.width) <= 4 && Math.abs(a.height - b.height) <= 4;
}

/** Strong vertical (or horizontal) edge at `pos`: 9 of 11 cross-section samples jump by ≥39 RGB sum. */
function strongEdge(data: Uint8ClampedArray, width: number, height: number, pos: number, cross: number, vertical: boolean): boolean {
  let steps = 0;
  const edge = Math.round(pos);
  for (let j = -5; j <= 5; j += 1) {
    const along = Math.round(cross + j * 3);
    const ax = vertical ? edge : along, ay = vertical ? along : edge;
    const bx = vertical ? ax - 2 : ax, by = vertical ? ay : ay - 2;
    if (ax < 0 || ay < 0 || ax >= width || ay >= height || bx < 0 || by < 0) continue;
    const a = (ay * width + ax) * 4, b = (by * width + bx) * 4;
    const diff = Math.abs(data[a] - data[b]) + Math.abs(data[a + 1] - data[b + 1]) + Math.abs(data[a + 2] - data[b + 2]);
    if (diff >= 39) steps += 1;
  }
  return steps >= 9;
}

/**
 * Nearest strong edges around `pointCss` on the frozen physical-pixel frame.
 * Returns null when there is no clean panel rectangle (so window/child candidates win).
 */
export function detectPanelRect(
  frame: { width: number; height: number; data: Uint8ClampedArray },
  pointCss: Point,
  ratioX: number,
  ratioY: number,
  topRect?: ScreenRect,
): ScreenRect | null {
  const minX = topRect ? Math.max(0, topRect.x) : 0, minY = topRect ? Math.max(0, topRect.y) : 0;
  const maxX = topRect ? Math.min(frame.width / ratioX, topRect.x + topRect.width) : frame.width / ratioX;
  const maxY = topRect ? Math.min(frame.height / ratioY, topRect.y + topRect.height) : frame.height / ratioY;
  const cx = Math.max(minX, Math.min(maxX - 1, pointCss.x)), cy = Math.max(minY, Math.min(maxY - 1, pointCss.y));
  const span = Math.max(1, Math.min(360, (maxX - minX) * 0.42));
  const find = (vertical: boolean, dir: -1 | 1): number | null => {
    const maxOffset = Math.min(span, dir < 0 ? (vertical ? cx - minX : cy - minY) : (vertical ? maxX - cx : maxY - cy));
    for (let offset = 4; offset <= maxOffset; offset += 2) {
      const pos = (vertical ? cx : cy) + dir * offset;
      const cross = (vertical ? cy : cx) * (vertical ? ratioY : ratioX);
      if (strongEdge(frame.data, frame.width, frame.height, pos * (vertical ? ratioX : ratioY), cross, vertical)) return pos;
    }
    return null;
  };
  const left = find(true, -1), right = find(true, 1), top = find(false, -1), bottom = find(false, 1);
  if (left === null || right === null || top === null || bottom === null) return null;
  const rect = { x: left, y: top, width: right - left, height: bottom - top };
  if (rect.width < 36 || rect.height < 24) return null;
  if (topRect && rect.width * rect.height > topRect.width * topRect.height * 0.92) return null;
  return rect;
}

/**
 * Hover candidates under the pointer: window first (default), then finer panel / child regions
 * from largest to smallest for Tab and wheel refinement, with full monitor last. Deduplicated.
 */
export function snapCandidates(
  point: Point,
  tops: ScreenRect[],
  children: ScreenRect[][],
  panel: ScreenRect | null,
  viewport: { width: number; height: number },
): ScreenRect[] {
  const topIndex = tops.findIndex((rect) => contains(rect, point));
  const top = topIndex >= 0 ? tops[topIndex] : undefined;
  const result: ScreenRect[] = [];
  const push = (rect: ScreenRect) => {
    if (rect.width < 8 || rect.height < 8) return;
    if (!result.some((existing) => nearEqual(existing, rect))) result.push(rect);
  };
  if (top) {
    push(top);
    const topArea = top.width * top.height;
    const deeper: ScreenRect[] = [];
    for (const child of children[topIndex] ?? []) {
      if (contains(child, point) && child.width * child.height < topArea - 64) deeper.push(child);
    }
    if (panel && panel.width * panel.height < topArea - 64) deeper.push(panel);
    deeper.sort((a, b) => b.width * b.height - a.width * a.height);
    for (const item of deeper) push(item);
  } else if (panel) {
    push(panel);
  }
  push({ x: 0, y: 0, width: viewport.width, height: viewport.height });
  return result;
}
