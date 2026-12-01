import type { ScreenRect } from "./api";

export type ScreenshotViewport = { width: number; height: number; dpr: number };

/** Native DPI and WebView layout may arrive on different turns when switching monitors. */
export function viewportMatchesDisplay(region: ScreenRect, dpi: number, viewport: ScreenshotViewport): boolean {
  return viewport.width > 0 && viewport.height > 0 && Math.abs(viewport.dpr - dpi) < 0.001
    && Math.abs(viewport.width * dpi - region.width) <= 2
    && Math.abs(viewport.height * dpi - region.height) <= 2;
}

/**
 * 换到另一块屏时视口要等布局更新。隐藏的 WebView 里计时器会被节流到秒级，
 * 所以同时等 resize 事件，视口一变就重新检查。
 */
function nextChange(): Promise<void> {
  return new Promise((resolve) => {
    const target = typeof window === "undefined" ? null : window;
    const done = () => { target?.removeEventListener("resize", done); clearTimeout(timer); resolve(); };
    const timer = setTimeout(done, 16);
    target?.addEventListener("resize", done);
  });
}

export async function waitForScreenshotViewport(
  region: ScreenRect, dpi: number, read: () => ScreenshotViewport,
): Promise<ScreenshotViewport | null> {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    const viewport = read();
    if (viewportMatchesDisplay(region, dpi, viewport)) return viewport;
    await nextChange();
  }
  return null;
}
