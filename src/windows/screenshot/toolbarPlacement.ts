import type { Monitor } from "@tauri-apps/api/window";
import type { ScreenRect } from "../../features/screenshot/api";
import type { SelectionSource } from "./useScreenshotEditor";

const INSET = 8;
const GAP = 6;
export type ToolbarSide = "above" | "below";

export const clampToViewport = (start: number, size: number, limit: number) =>
  Math.max(0, Math.min(start, limit - size));

export function monitorWorkArea(monitor: Monitor | null, scale: number, scaleY: number): ScreenRect | null {
  if (!monitor?.workArea) return null;
  const { position, size } = monitor.workArea;
  return {
    x: (position.x - monitor.position.x) / scale,
    y: (position.y - monitor.position.y) / scaleY,
    width: size.width / scale,
    height: size.height / scaleY,
  };
}

export function placeToolbar(rect: ScreenRect, source: SelectionSource, bar: { width: number; height: number },
  viewport: { width: number; height: number }, workArea: ScreenRect | null) {
  const right = rect.x + rect.width;
  const bottom = rect.y + rect.height;
  const inside = {
    left: clampToViewport(right - INSET - bar.width, bar.width, viewport.width),
    top: clampToViewport(bottom - INSET - bar.height, bar.height, viewport.height),
    side: "below" as ToolbarSide,
  };
  if (source === "snap" && rect.width >= bar.width + 2 * INSET && rect.height >= bar.height + 2 * INSET) return inside;

  const left = clampToViewport(right - bar.width, bar.width, viewport.width);
  const workTop = Math.max(0, workArea?.y ?? 0);
  const workBottom = Math.min(viewport.height, workArea ? workArea.y + workArea.height : viewport.height);
  const below = bottom + GAP;
  const above = rect.y - GAP - bar.height;
  if (below >= workTop && below + bar.height <= workBottom) return { left, top: below, side: "below" as const };
  if (above >= workTop && above + bar.height <= workBottom) return { left, top: above, side: "above" as const };
  return inside;
}

export function placeToolbarPanel(preferred: ToolbarSide, height: number, above: number, below: number) {
  const other = preferred === "above" ? "below" : "above";
  const spaces = { above, below };
  return spaces[preferred] >= height + GAP || spaces[preferred] >= spaces[other] ? preferred : other;
}

export function placeTooltip(
  target: { left: number; top: number; right: number; bottom: number; width: number; height: number },
  tip: { width: number; height: number },
  viewport: { width: number; height: number },
): { left: number; top: number; side: ToolbarSide } {
  const maxLeft = Math.max(INSET, viewport.width - INSET - tip.width);
  const left = Math.max(INSET, Math.min(maxLeft, Math.round(target.left + target.width / 2 - tip.width / 2)));
  const spaceAbove = target.top - INSET;
  const spaceBelow = viewport.height - target.bottom - INSET;
  const needed = tip.height + GAP;
  const side: ToolbarSide = spaceAbove >= needed ? "above"
    : spaceBelow >= needed ? "below"
      : spaceBelow >= spaceAbove ? "below" : "above";
  const rawTop = side === "above" ? target.top - GAP - tip.height : target.bottom + GAP;
  const maxTop = Math.max(INSET, viewport.height - INSET - tip.height);
  const top = Math.max(INSET, Math.min(maxTop, Math.round(rawTop)));
  return { left, top, side };
}
