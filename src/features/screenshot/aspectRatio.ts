import type { Point } from "./annotations";
import type { ScreenRect } from "./api";

export const ASPECT_PRESETS = ["free", "1:1", "4:3", "3:4", "16:9", "9:16"] as const;
export type AspectPreset = (typeof ASPECT_PRESETS)[number];

export function aspectValue(preset: AspectPreset): number | null {
  if (preset === "free") return null;
  const [w, h] = preset.split(":").map(Number);
  return w / h;
}

/** Drag from `from` toward `to` with a locked width/height ratio, staying inside `width × height`. */
export function rectWithAspect(from: Point, to: Point, ratio: number, width: number, height: number): ScreenRect {
  const dirX = to.x >= from.x ? 1 : -1, dirY = to.y >= from.y ? 1 : -1;
  const availW = Math.max(0, dirX > 0 ? width - from.x : from.x);
  const availH = Math.max(0, dirY > 0 ? height - from.y : from.y);
  const w = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y) * ratio, 1);
  const scale = Math.min(1, availW / w, (availH * ratio) / w);
  const widthOut = w * scale, heightOut = widthOut / ratio;
  return {
    x: dirX > 0 ? from.x : from.x - widthOut,
    y: dirY > 0 ? from.y : from.y - heightOut,
    width: widthOut,
    height: heightOut,
  };
}

/** Fits `base` into the nearest aspect ratio around its centre, clamped to the viewport. */
export function fitAspectInside(base: ScreenRect, ratio: number, width: number, height: number): ScreenRect {
  let w = Math.min(width, base.width), h = w / ratio;
  if (h > height || h > base.height) { h = Math.min(height, base.height); w = h * ratio; }
  if (w > width) { w = width; h = w / ratio; }
  const x = Math.max(0, Math.min(width - w, base.x + base.width / 2 - w / 2));
  const y = Math.max(0, Math.min(height - h, base.y + base.height / 2 - h / 2));
  return { x, y, width: w, height: h };
}
