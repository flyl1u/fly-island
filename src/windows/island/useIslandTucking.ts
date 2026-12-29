import { useCallback, useEffect, useRef, useState } from "react";
import type { IslandSettings } from "../../features/appearance/types";
import { listenIslandHover } from "./api";
import { idlePlan } from "./idleCollapse";
import { keepVisibleReason, keepVisibleChangesAt } from "./keepVisible";
import { logDiagnostic } from "../../features/diagnostics/api";
import { canAutoTuck, releasesIdleTuck, retractsPeek, revealsForKeepVisible } from "./tuckRules";
import { useBrowserAutoTuck, useIdleTuck, useRevealOnMessage } from "./useIslandAutomation";
import { browserCollapsedLeaveTuck } from "./browserTuck";
import { isEditingText } from "./useHoverExpand";
import type { useIslandNavigation } from "./useIslandNavigation";
import { useOutsideClick } from "./useOutsideClick";
import { useTuckPeek } from "./useTuckPeek";
import { isIslandPickerOpen, useIslandPickerOpen } from "../../lib/islandPicker";

type IslandTuckingOptions = {
  settings: IslandSettings;
  navigation: ReturnType<typeof useIslandNavigation>;
  hasMessagePreview: boolean;
  onHoverEnter?: () => void;
  /** What "Stay visible while…" looks at (keepVisible.ts). */
  activity: Parameters<typeof keepVisibleReason>[1];
  /** Game mode holds the island back or tucked it; keep-visible does not undo that. */
  gameHolds: boolean;
  browserOnIslandMonitor?: boolean;
};

/**
 * Collapsing the open island once the cursor has been away long enough (A), tucking the
 * collapsed island away when idle (B), sliding it out for what needs to be seen, and ending a peek.
 */
export function useIslandTucking({ settings, navigation, hasMessagePreview, onHoverEnter, activity, gameHolds, browserOnIslandMonitor }: IslandTuckingOptions) {
  const { mode, page, isTucked, isPeeking, peekRetractDelayMs, tuckSource, idleTuck, collapseIsland, tuckForBrowser, revealIsland, revealForMessage, endPeek } = navigation;
  const browserEnabled = canAutoTuck(settings, "browser");
  const browserActive = browserEnabled && browserOnIslandMonitor === true;
  const browserCollapsedLeaveTuckRef = useRef<() => void>(() => {});
  const browserLeaveTimerRef = useRef<number | undefined>(undefined);
  const nativeHoverRef = useRef(false);
  const handleIslandHoverChange = useCallback((inside: boolean) => {
    nativeHoverRef.current = inside;
    window.clearTimeout(browserLeaveTimerRef.current);
    if (inside) { onHoverEnter?.(); return; }
    // The hover hook closes an expanded island in a following render. Check after that
    // collapse settles, and cancel on re-entry, so this never tucks an island still in use.
    browserLeaveTimerRef.current = window.setTimeout(
      () => browserCollapsedLeaveTuckRef.current(),
      Math.max(100, settings.hoverCollapseDelayMs + 80),
    );
  }, [settings.hoverCollapseDelayMs, onHoverEnter]);
  const isHovering = useIslandHovering(handleIslandHoverChange);
  const holdReason = useKeepVisible(settings, activity, gameHolds);
  const keepVisibleForUnseenMessages = holdReason === "keep_visible_unseen_message";
  const browserState = {
    enabled: browserEnabled, browserOnIslandMonitor: browserActive, mode,
    collapseOnLeave: settings.browserAutoTuckCollapseOnLeave, isTucked, tuckSource,
    isHovering, summoned: navigation.openReason === "shortcut", gameHolds, hasMessagePreview, keepVisibleForUnseenMessages, isPreviewing: navigation.isPreviewing,
  };
  browserCollapsedLeaveTuckRef.current = () => {
    // A browser-tucked island can slide out under the cursor without ever becoming expanded.
    // The browser decision normally catches this on the next render; use the native leave event
    // as well so the collapsed bar cannot remain visible after the cursor has gone.
    if (browserCollapsedLeaveTuck(browserState)) tuckForBrowser();
  };
  useEffect(() => () => window.clearTimeout(browserLeaveTimerRef.current), []);
  const pickerOpen = useIslandPickerOpen();
  const revealForBrowser = useCallback(() => revealIsland("browser"), [revealIsland]);
  const collapseOnOutsideClick = useCallback(() => {
    if (!isIslandPickerOpen()) collapseIsland("focus_lost");
  }, [collapseIsland]);
  useRevealOnMessage(hasMessagePreview, isTucked, revealForMessage);
  const browserDecision = useBrowserAutoTuck(browserState, tuckForBrowser, revealForBrowser);
  useOutsideClick(browserDecision === "waiting_summon" && !pickerOpen, collapseOnOutsideClick);
  const tuckState = {
    isTucked, isPeeking, tuckSource, holdReason, browserActive, hasMessagePreview, isPreviewing: navigation.isPreviewing, gameHolds,
  };
  const revealForActivity = revealsForKeepVisible(tuckState);
  const releaseIdle = !browserActive && !gameHolds && !navigation.isPreviewing && releasesIdleTuck(settings, tuckSource);
  useEffect(() => {
    if (releaseIdle) revealIsland("idle_tuck_disabled");
    else if (revealForActivity && !keepVisibleForUnseenMessages) revealIsland("keep_visible");
    // An unseen message keeps the original peek (and tuck owner), including when its preview
    // was suppressed by game mode or the reveal-on-message setting.
    else if (revealForActivity && !hasMessagePreview) revealForMessage();
  }, [releaseIdle, revealForActivity, revealIsland, keepVisibleForUnseenMessages, hasMessagePreview, revealForMessage]);
  // A showing preview holds the idle timer, which then restarts in full once it ends.
  const tuckWhenIdle = useCallback(
    () => idleTuck(settings.autoTuckRetract ? settings.autoTuckRetractDelayMs : null),
    [idleTuck, settings.autoTuckRetract, settings.autoTuckRetractDelayMs],
  );
  // Closing under a draft would lose it; the next keystroke or move starts the wait again.
  const collapseWhenIdle = useCallback(() => {
    if (!isEditingText() && !isIslandPickerOpen()) collapseIsland("idle_timer");
    else logDiagnostic("island", "collapse_blocked", { reason: "editing_or_picker" });
  }, [collapseIsland]);
  const plan = navigation.isPreviewing || pickerOpen || browserActive ? null : idlePlan(mode, settings, hasMessagePreview, isHovering, holdReason !== null);
  const autoTuckBlocked = browserActive ? keepVisibleForUnseenMessages && tuckSource !== "manual" : canAutoTuck(settings, "idle_timer");
  const tuckBlocked = mode === "collapsed" && !isTucked && autoTuckBlocked
    ? navigation.isPreviewing ? "panel_preview" : pickerOpen ? "picker_open" : hasMessagePreview ? "message" : holdReason
    : null;
  useEffect(() => {
    if (tuckBlocked) logDiagnostic("island", "tuck_blocked", { reason: tuckBlocked });
  }, [tuckBlocked]);
  useIdleTuck(
    plan !== null,
    plan?.seconds ?? 0,
    isTucked,
    `${mode}:${page}`,
    plan?.action === "collapse" ? collapseWhenIdle : tuckWhenIdle,
  );
  // A preview holds the peek; the island slides back once it has gone and the cursor is away.
  const retractDelay = mode === "expanded"
    ? Math.max(settings.hoverCollapseDelayMs + 80, peekRetractDelayMs ?? 300)
    : peekRetractDelayMs ?? undefined;
  useTuckPeek(!releaseIdle && tuckSource !== "browser" && retractsPeek(tuckState), endPeek, retractDelay);
  return nativeHoverRef;
}

/**
 * Whether "Stay visible while…" holds the island now. Re-checked when a todo timer that holds it
 * runs out, which nothing else re-renders for: the island used to stay out after the timer ended.
 */
function useKeepVisible(settings: IslandSettings, activity: IslandTuckingOptions["activity"], gameHolds: boolean) {
  const [, rerender] = useState(0);
  const now = Date.now();
  const changesAt = keepVisibleChangesAt(settings, activity, now);
  useEffect(() => {
    if (changesAt === null) return;
    const timer = window.setTimeout(() => rerender((count) => count + 1), Math.max(0, changesAt - Date.now()) + 50);
    return () => window.clearTimeout(timer);
  }, [changesAt]);
  return keepVisibleReason(settings, activity, now, gameHolds);
}

/** Whether the cursor is over the island, from the native hover events. */
function useIslandHovering(onChange?: (inside: boolean) => void) {
  const [isHovering, setIsHovering] = useState(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  useEffect(() => {
    let didCancel = false;
    let unlisten: (() => void) | null = null;
    void listenIslandHover((inside) => {
      onChangeRef.current?.(inside);
      setIsHovering(inside);
    })
      .then((next) => {
        if (didCancel) next();
        else unlisten = next;
      })
      .catch((error) => console.error("Failed to listen for island hover", error));
    return () => {
      didCancel = true;
      unlisten?.();
    };
  }, []);
  return isHovering;
}
