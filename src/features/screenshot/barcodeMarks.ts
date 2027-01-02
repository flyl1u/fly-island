// Maps decoded barcode centers (crop pixel coordinates) into overlay CSS coordinates.
import type { BarcodeHit, ScreenRect } from "./api.ts";

export type OverlayCodeMark = { x: number; y: number; text: string; format: string };

export function barcodeMarks(hits: readonly BarcodeHit[], scale: number, scaleY: number, rect: ScreenRect): OverlayCodeMark[] {
  if (!hits.length || scale <= 0 || scaleY <= 0) return [];
  return hits.map((hit) => ({
    x: rect.x + hit.centerX / scale,
    y: rect.y + hit.centerY / scaleY,
    text: hit.text,
    format: hit.format,
  }));
}
