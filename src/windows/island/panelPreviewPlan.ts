import type { PanelPreviewMode, PanelPreviewRequest } from "../settings/panelPreview";
import type { IslandMode, IslandPage } from "./types";
import type { IslandSettings } from "../../features/appearance/types";

export type PreviewSnapshot = {
  mode: IslandMode;
  page: IslandPage;
  isTucked: boolean;
  retractsAfterPeek: boolean;
  peekRetractDelayMs: number | null;
};

const PREVIEW_PAGES: Partial<Record<PanelPreviewMode, IslandPage>> = {
  todoPanel: "todo", agentsPanel: "agents", batteryPanel: "battery", offWorkCountdownPanel: "offWorkCountdown", musicPanel: "music",
};

export function panelPreviewPage(mode: PanelPreviewMode | null) {
  return mode === null ? undefined : PREVIEW_PAGES[mode];
}

export function previewCollapsedWidth(request: PanelPreviewRequest | null,
  settings: Pick<IslandSettings, "collapsedAutoWidth" | "collapsedAutoWidthMin" | "collapsedAutoWidthMax">) {
  if (!settings.collapsedAutoWidth) return undefined;
  if (request?.mode === "collapsedMin") return request.width ?? settings.collapsedAutoWidthMin;
  if (request?.mode === "collapsedMax") return request.width ?? settings.collapsedAutoWidthMax;
  return undefined;
}

export function previewTarget(request: PanelPreviewMode, current: PreviewSnapshot): PreviewSnapshot {
  return {
    ...current,
    mode: request === "expanded" || panelPreviewPage(request) !== undefined ? "expanded" : "collapsed",
    isTucked: request === "tucked",
    retractsAfterPeek: false,
    peekRetractDelayMs: null,
  };
}

/** Navigation from a user or a full-screen app always wins over returning from a preview. */
export function shouldRestorePreview(target: PreviewSnapshot, current: PreviewSnapshot, activity: {
  hovering: boolean;
  interacted: boolean;
  blocked: boolean;
}) {
  return !activity.hovering && !activity.interacted && !activity.blocked
    && current.mode === target.mode && current.isTucked === target.isTucked && current.page === target.page;
}
