import type { ScreenRect } from "./api";

export type DisplayFit = {
  width: number;
  height: number;
  physicalWidth: number;
  physicalHeight: number;
  isNative: boolean;
};

/**
 * Maps a CSS selection rectangle into exact clamped physical pixel bounds on the backing frame.
 * Computes right/bottom edges independently from left/top so rounding never overflows the frame.
 */
export function cropPhysicalRect(
  rect: ScreenRect,
  scale: number,
  scaleY: number,
  maxWidth: number,
  maxHeight: number,
): ScreenRect {
  const safeMaxW = Math.max(1, Math.floor(maxWidth));
  const safeMaxH = Math.max(1, Math.floor(maxHeight));
  const left = Math.max(0, Math.min(safeMaxW - 1, Math.round(rect.x * scale)));
  const top = Math.max(0, Math.min(safeMaxH - 1, Math.round(rect.y * scaleY)));
  const right = Math.max(left + 1, Math.min(safeMaxW, Math.round((rect.x + rect.width) * scale)));
  const bottom = Math.max(top + 1, Math.min(safeMaxH, Math.round((rect.y + rect.height) * scaleY)));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * Fits an image (in physical pixels) into a CSS container without upscaling past 1:1 physical
 * pixels on HiDPI displays. Returned CSS dimensions divide cleanly onto the device pixel grid.
 */
export function fitDisplaySize(
  naturalWidth: number,
  naturalHeight: number,
  maxCssWidth: number,
  maxCssHeight: number,
  dpr: number,
  capAtNative = true,
): DisplayFit {
  const srcW = Math.max(1, Math.round(naturalWidth));
  const srcH = Math.max(1, Math.round(naturalHeight));
  const safeDpr = Math.max(1, dpr || 1);
  const availW = Math.max(1, maxCssWidth);
  const availH = Math.max(1, maxCssHeight);
  const nativeScale = 1 / safeDpr;
  const scale = Math.min(
    capAtNative ? nativeScale : Number.POSITIVE_INFINITY,
    availW / srcW,
    availH / srcH,
  );
  let physicalWidth = Math.max(1, Math.round(srcW * scale * safeDpr));
  let physicalHeight = Math.max(1, Math.round(srcH * scale * safeDpr));
  const fitsNative = srcW <= Math.floor(availW * safeDpr) + 1 && srcH <= Math.floor(availH * safeDpr) + 1;
  if (capAtNative && fitsNative && Math.abs(physicalWidth - srcW) <= 1 && Math.abs(physicalHeight - srcH) <= 1) {
    physicalWidth = srcW;
    physicalHeight = srcH;
  }
  return {
    width: physicalWidth / safeDpr,
    height: physicalHeight / safeDpr,
    physicalWidth,
    physicalHeight,
    isNative: physicalWidth === srcW && physicalHeight === srcH,
  };
}

/** Physical pixel thickness of the pinned-image outer glow margin (matches Rust `pin_physical_dimensions`). */
export function pinGlowPixels(dpr: number): number {
  return Math.max(1, Math.round(8 * Math.max(1, dpr || 1)));
}

/** Computes exact physical drawing dimensions for a pinned image inside its window. */
export function pinDrawSize(
  naturalWidth: number,
  naturalHeight: number,
  windowPhysicalWidth: number,
  windowPhysicalHeight: number,
  dpr: number,
): { width: number; height: number; glow: number; isNative: boolean } {
  const glow = pinGlowPixels(dpr);
  const stageW = Math.max(1, Math.round(windowPhysicalWidth) - glow * 2);
  const stageH = Math.max(1, Math.round(windowPhysicalHeight) - glow * 2);
  const srcW = Math.max(1, Math.round(naturalWidth));
  const srcH = Math.max(1, Math.round(naturalHeight));
  if (Math.abs(stageW - srcW) <= 1 && Math.abs(stageH - srcH) <= 1) {
    return { width: srcW, height: srcH, glow, isNative: true };
  }
  const scale = Math.min(stageW / srcW, stageH / srcH);
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));
  return { width, height, glow, isNative: width === srcW && height === srcH };
}

/**
 * Draws an image onto a backing canvas at exact physical pixel resolution.
 * - At 1:1 physical pixels: disables smoothing for bit-exact pixel transfer.
 * - When shrinking by >2x: uses progressive half-stepped downscaling with high-quality filtering
 *   to avoid single-pass bilinear aliasing and blur on sharp UI text.
 */
export function drawCrispCanvas(
  target: HTMLCanvasElement,
  source: HTMLImageElement | HTMLCanvasElement,
  targetWidth: number,
  targetHeight: number,
): void {
  const dstW = Math.max(1, Math.round(targetWidth));
  const dstH = Math.max(1, Math.round(targetHeight));
  if (target.width !== dstW) target.width = dstW;
  if (target.height !== dstH) target.height = dstH;
  const context = target.getContext("2d");
  if (!context) return;
  const srcW = source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const srcH = source instanceof HTMLImageElement ? source.naturalHeight : source.height;
  if (srcW <= 0 || srcH <= 0) return;

  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, dstW, dstH);

  if (dstW === srcW && dstH === srcH) {
    context.imageSmoothingEnabled = false;
    context.drawImage(source, 0, 0);
    return;
  }

  let current: HTMLImageElement | HTMLCanvasElement = source;
  let curW = srcW;
  let curH = srcH;
  while (curW > dstW * 2 || curH > dstH * 2) {
    const nextW = curW > dstW * 2 ? Math.max(dstW, Math.round(curW / 2)) : curW;
    const nextH = curH > dstH * 2 ? Math.max(dstH, Math.round(curH / 2)) : curH;
    const step = document.createElement("canvas");
    step.width = nextW;
    step.height = nextH;
    const stepCtx = step.getContext("2d");
    if (!stepCtx) break;
    stepCtx.imageSmoothingEnabled = true;
    stepCtx.imageSmoothingQuality = "high";
    stepCtx.drawImage(current, 0, 0, nextW, nextH);
    current = step;
    curW = nextW;
    curH = nextH;
  }

  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(current, 0, 0, curW, curH, 0, 0, dstW, dstH);
}
