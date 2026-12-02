import { useCallback, useLayoutEffect, useState, type AnimationEvent, type RefObject } from "react";
import { planLyricMarquee, type LyricMarqueePlan } from "./lyricMarquee";

export type MarqueePhase = "scroll" | "return" | "done";

type MarqueeState = {
  key: string;
  plan: LyricMarqueePlan;
  phase: MarqueePhase;
  pass: number;
};

function samePlan(a: LyricMarqueePlan, b: LyricMarqueePlan) {
  return (
    a.scrolls === b.scrolls &&
    a.distancePx === b.distancePx &&
    a.startHoldMs === b.startHoldMs &&
    a.scrollMs === b.scrollMs &&
    a.endHoldMs === b.endHoldMs &&
    a.passes === b.passes &&
    a.returnToStart === b.returnToStart
  );
}

/**
 * Measures the collapsed lyric slot once per line / resize / font change and advances the CSS
 * marquee phase on `animationend`. Never schedules per-frame timers or state updates.
 */
export function useLyricMarquee({
  containerRef,
  trackRef,
  enabled,
  lineKey,
  lineDurationMs,
  fontTrigger,
}: {
  containerRef: RefObject<HTMLSpanElement | null>;
  trackRef: RefObject<HTMLSpanElement | null>;
  enabled: boolean;
  lineKey: string;
  lineDurationMs: number | null;
  fontTrigger: string;
}) {
  const [state, setState] = useState<MarqueeState | null>(null);

  useLayoutEffect(() => {
    if (!enabled) {
      setState((current) => (current === null ? current : null));
      return;
    }
    const container = containerRef.current;
    const track = trackRef.current;
    if (!container || !track) return;

    const measure = () => {
      const containerWidth = container.clientWidth;
      const isBox = getComputedStyle(track).display === "inline-block";
      const contentWidth = isBox ? track.scrollWidth : container.scrollWidth;
      const plan = planLyricMarquee({ enabled, containerWidth, contentWidth, lineDurationMs });
      setState((current) => {
        if (!plan.scrolls) return current === null ? current : null;
        if (current && current.key === lineKey && samePlan(current.plan, plan)) return current;
        return {
          key: lineKey,
          plan,
          phase: current && current.key === lineKey ? current.phase : "scroll",
          pass: current && current.key === lineKey ? current.pass : 0,
        };
      });
    };

    measure();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    observer?.observe(container);
    const fonts = document.fonts;
    let cancelled = false;
    const onFonts = () => { if (!cancelled) measure(); };
    fonts?.addEventListener?.("loadingdone", onFonts);
    void fonts?.ready?.then(onFonts);

    return () => {
      cancelled = true;
      observer?.disconnect();
      fonts?.removeEventListener?.("loadingdone", onFonts);
    };
  }, [containerRef, trackRef, enabled, lineKey, lineDurationMs, fontTrigger]);

  const active = state && state.key === lineKey && state.plan.scrolls && state.phase !== "done" ? state : null;

  const onAnimationEnd = useCallback((event: AnimationEvent<HTMLSpanElement>) => {
    // Ignore bubbled word-fill animationend events from CollapsedSungWords children.
    if (event.target !== event.currentTarget) return;
    const name = event.animationName;
    setState((current) => {
      if (!current || current.key !== lineKey) return current;
      if (name === "collapsed-lyric-scroll") {
        if (current.pass + 1 < current.plan.passes || current.plan.returnToStart) {
          return { ...current, phase: "return" };
        }
        return current;
      }
      if (name === "collapsed-lyric-return") {
        if (current.pass + 1 < current.plan.passes) {
          return { ...current, phase: "scroll", pass: current.pass + 1 };
        }
        return { ...current, phase: "done" };
      }
      return current;
    });
  }, [lineKey]);

  return {
    scrolling: active !== null,
    phase: active?.phase ?? null,
    plan: active?.plan ?? null,
    onAnimationEnd,
  };
}
