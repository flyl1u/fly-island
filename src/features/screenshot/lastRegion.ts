import type { ScreenRect } from "./api";

let last: { rect: ScreenRect; viewport: { width: number; height: number } } | null = null;

/** Remembers the last completed selection for this app run (memory only, never written to disk). */
export function rememberLastRegion(rect: ScreenRect, viewport: { width: number; height: number }) {
  last = { rect: { ...rect }, viewport: { ...viewport } };
}

/** Returns the last region if it still fits inside the current monitor's CSS viewport. */
export function lastRegionFor(viewport: { width: number; height: number }): ScreenRect | null {
  if (!last) return null;
  const { rect } = last;
  if (rect.width < 8 || rect.height < 8 || rect.x < 0 || rect.y < 0
    || rect.x + rect.width > viewport.width || rect.y + rect.height > viewport.height) return null;
  return { ...rect };
}
