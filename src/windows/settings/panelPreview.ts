import { COLLAPSED_WIDTH } from "../../features/appearance/settingsLimits.ts";

const PANEL_PREVIEW_MODES = [
  "expanded", "collapsed", "tucked", "lyrics", "musicWave", "todoIcon", "collapsedMin", "collapsedMax", "centeredClock", "message",
  "todoPanel", "agentsPanel", "batteryPanel", "offWorkCountdownPanel", "musicPanel",
] as const;
export type PanelPreviewMode = (typeof PANEL_PREVIEW_MODES)[number];
export type PanelPreviewRequest = { mode: PanelPreviewMode; width?: number };
export type RequestPanelPreview = (mode: PanelPreviewMode, width?: number) => void;

const REQUEST_MAX_AGE_MS = 2_000;
export const PREVIEW_IDLE_MS = 2_500;

/** Old { mode, requestedAt } requests remain valid; malformed or stale data does nothing. */
export function parsePanelPreview(stored: string | null, now = Date.now()): PanelPreviewRequest | null {
  if (stored === null) return null;
  try {
    const request = JSON.parse(stored) as { mode?: unknown; requestedAt?: unknown; width?: unknown } | null;
    if (!request || typeof request.requestedAt !== "number" || !Number.isFinite(request.requestedAt)) return null;
    const age = now - request.requestedAt;
    if (age < 0 || age >= REQUEST_MAX_AGE_MS) return null;
    const mode = PANEL_PREVIEW_MODES.find((candidate) => candidate === request.mode);
    if (!mode) return null;
    if (request.width === undefined) return { mode };
    const { width } = request;
    return (mode === "collapsedMin" || mode === "collapsedMax") && typeof width === "number"
      && Number.isInteger(width) && width >= COLLAPSED_WIDTH.min && width <= COLLAPSED_WIDTH.max ? { mode, width } : null;
  } catch {
    return null;
  }
}
