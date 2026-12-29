export type TuckSource = "manual" | "idle" | "game" | "browser";

export type BrowserTuckState = {
  enabled: boolean;
  browserOnIslandMonitor: boolean;
  mode: "collapsed" | "expanded";
  collapseOnLeave: boolean;
  isTucked: boolean;
  tuckSource: TuckSource | null;
  isHovering: boolean;
  /** True when the expanded panel was actively summoned (e.g. via shortcut). */
  summoned?: boolean;
  gameHolds: boolean;
  hasMessagePreview: boolean;
  keepVisibleForUnseenMessages: boolean;
  isPreviewing: boolean;
};

type BrowserLeaveState = Pick<
  BrowserTuckState,
  | "enabled"
  | "browserOnIslandMonitor"
  | "mode"
  | "collapseOnLeave"
  | "isTucked"
  | "tuckSource"
  | "isHovering"
  | "gameHolds"
  | "hasMessagePreview"
  | "keepVisibleForUnseenMessages"
  | "isPreviewing"
>;

export function browserCollapsedLeaveTuck(state: BrowserLeaveState) {
  return state.enabled && state.browserOnIslandMonitor && state.collapseOnLeave
    && state.mode === "collapsed" && !state.isTucked && state.tuckSource !== "manual"
    && !state.isHovering && !state.gameHolds && !state.hasMessagePreview && !state.keepVisibleForUnseenMessages && !state.isPreviewing;
}

export function browserTuckDecision(
  state: BrowserTuckState,
  tuckedSinceBrowserCameFront = false,
  pointerEnteredExpanded = true,
) {
  const active = state.enabled && state.browserOnIslandMonitor;
  const ownsTuck = state.tuckSource === "browser";
  if (!active && !ownsTuck) return state.enabled ? null : "disabled";
  if (state.gameHolds) return "blocked_game";
  if (state.isPreviewing) return "blocked_settings_preview";
  if (!active) return state.enabled ? "revealed_browser_left" : "revealed_disabled";
  if (state.hasMessagePreview) return "blocked_message_preview";
  if (state.tuckSource === "manual") return "skipped_already_tucked";
  if (state.keepVisibleForUnseenMessages) return "blocked_unseen_message";
  if (state.isTucked) {
    if (ownsTuck) return "tucked";
    return state.tuckSource === "idle" ? "took_over_idle_tuck" : "skipped_already_tucked";
  }
  if (!state.collapseOnLeave && (state.mode === "expanded" || tuckedSinceBrowserCameFront)) {
    return "stays_visible";
  }
  if (state.isHovering) return "waiting_hover";
  if (state.mode === "expanded" && state.summoned && !pointerEnteredExpanded) {
    return "waiting_summon";
  }
  return "tucked";
}
