import { useLayoutEffect, useRef, type RefObject } from "react";
import type { AgentHostDisplay, AgentSessionGroup, AgentSessionSort, AgentSessionView } from "../appearance/types";
import type { AgentSessionSummary } from "./api";
import { measureVisibleAgentListHeight, type AgentListItemMeasure } from "./listHeight";

type AgentListHeightOptions = {
  /** False when empty, showing an alert/approval card, or no callback is provided. */
  active: boolean;
  maxVisibleRows: number;
  sessions: AgentSessionSummary[];
  view: AgentSessionView;
  sort: AgentSessionSort;
  group: AgentSessionGroup;
  hostDisplay: AgentHostDisplay;
  showActivity: boolean;
  showElapsed: boolean;
  showModel: boolean;
  onHeightChange?: (height: number | null) => void;
};

/**
 * Measures the unscaled height needed for up to `maxVisibleRows` sessions (plus any group
 * headings before or between them) inside `.agent-sessions__list`. Observes each visible row's
 * inner button rather than the `<li>` itself so archive fold/unfold animations on the `<li>`
 * neither jitter the island height nor read 0px during an undo unfold.
 */
export function useAgentListHeight(
  listRef: RefObject<HTMLUListElement | null>,
  {
    active,
    maxVisibleRows,
    sessions,
    view,
    sort,
    group,
    hostDisplay,
    showActivity,
    showElapsed,
    showModel,
    onHeightChange,
  }: AgentListHeightOptions,
) {
  const lastReportedRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    const report = (height: number | null) => {
      if (lastReportedRef.current === height) return;
      lastReportedRef.current = height;
      onHeightChange?.(height);
    };

    const list = listRef.current;
    if (!active || !list || !onHeightChange) {
      report(null);
      return;
    }

    const collectVisibleTargets = () => {
      const limit = Math.max(0, Math.floor(maxVisibleRows));
      const observed: HTMLElement[] = [];
      const items: AgentListItemMeasure[] = [];
      let shownSessions = 0;
      for (const child of Array.from(list.children)) {
        if (shownSessions >= limit) break;
        const isSession = child.hasAttribute("data-session-key");
        const element = isSession && child.firstElementChild instanceof HTMLElement
          ? child.firstElementChild
          : child instanceof HTMLElement ? child : null;
        if (!element) continue;
        observed.push(element);
        items.push({ isSession, height: element.offsetHeight });
        if (isSession) shownSessions += 1;
      }
      return { observed, items };
    };

    const measure = () => {
      const { items } = collectVisibleTargets();
      const gap = parseFloat(getComputedStyle(list).rowGap) || 0;
      const height = measureVisibleAgentListHeight(items, maxVisibleRows, gap);
      if (height > 0) report(height);
    };

    measure();

    const observer = new ResizeObserver(measure);
    for (const element of collectVisibleTargets().observed) observer.observe(element);
    return () => observer.disconnect();
  }, [active, listRef, maxVisibleRows, sessions, view, sort, group, hostDisplay, showActivity, showElapsed, showModel, onHeightChange]);

  // Clear stale measurement on unmount so reopening the Agent page starts from a fresh estimate.
  useLayoutEffect(() => () => {
    if (lastReportedRef.current !== null) {
      lastReportedRef.current = null;
      onHeightChange?.(null);
    }
  }, [onHeightChange]);
}
