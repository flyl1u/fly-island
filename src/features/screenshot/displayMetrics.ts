type Size = { width: number; height: number };

/** Hidden WebViews can retain old CSS sizes/DPR. Always map actual source pixels to the
 * current viewport, independently on each axis; recompute when the layout changes. */
export function screenshotScale(frame: Size, viewport: Size): { x: number; y: number } {
  return { x: frame.width / Math.max(1, viewport.width), y: frame.height / Math.max(1, viewport.height) };
}
