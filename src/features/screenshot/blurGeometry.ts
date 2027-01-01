import type { Annotation, Point } from "./annotations";

export type BlurEffect = "mosaic" | "gaussian" | "solid";
export type BlurMode = "rectangle" | "brush";
export type BlurAnnotation = { kind: BlurEffect; size: number; color?: string } &
  ({ from: Point; to: Point } | { points: Point[]; brushWidth: number });

export const MAX_BLUR_SIZE = 40;
export const DEFAULT_BLUR_SIZE: Record<BlurEffect, number> = { mosaic: 12, gaussian: 12, solid: 12 };

export function isBlur(item: Annotation | null | undefined): item is BlurAnnotation {
  return item?.kind === "mosaic" || item?.kind === "gaussian" || item?.kind === "solid";
}

export function blurBounds(item: BlurAnnotation) {
  if ("from" in item) {
    return {
      x: Math.min(item.from.x, item.to.x),
      y: Math.min(item.from.y, item.to.y),
      width: Math.abs(item.to.x - item.from.x),
      height: Math.abs(item.to.y - item.from.y),
    };
  }
  const radius = item.brushWidth / 2;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const { x, y } of item.points) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  return { x: left - radius, y: top - radius, width: right - left + item.brushWidth, height: bottom - top + item.brushWidth };
}

/** Gaussian samples three standard deviations from the mask; mosaics need their partial cells. */
export function blurPadding(items: readonly Annotation[]) {
  return Math.ceil(items.reduce((padding, item) => isBlur(item)
    ? Math.max(padding, item.kind === "gaussian" ? item.size * 3 : item.size)
    : padding, 0));
}
