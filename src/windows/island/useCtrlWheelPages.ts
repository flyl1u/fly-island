import { useEffect, useRef } from "react";
import type { IslandMode, IslandPage } from "./types";
import { nextWheelPage } from "./wheelPages";
import { feedWheelGesture, IDLE_WHEEL_GESTURE, WHEEL_SWITCH_THRESHOLD } from "./collapsedWheel";

export { wheelPageOrder } from "./wheelPages";

type CtrlWheelOptions = {
  enabled: boolean;
  headerEnabled: boolean;
  mode: IslandMode;
  page: IslandPage;
  pages: IslandPage[];
  onPageChange: (page: IslandPage) => void;
};

/**
 * Ctrl + wheel over the expanded island or optional plain wheel over its header switches pages.
 * A mouse notch steps immediately. Small touchpad deltas retain gesture filtering.
 */
export function useCtrlWheelPages(options: CtrlWheelOptions) {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  useEffect(() => {
    if (!options.enabled && !options.headerEnabled) return;
    let gesture = IDLE_WHEEL_GESTURE;
    let renderedPage: IslandPage | undefined;
    let requestedPage: IslandPage | undefined;
    const handleWheel = (event: WheelEvent) => {
      const { enabled, headerEnabled, mode, page, pages, onPageChange } = optionsRef.current;
      const overHeader = event.target instanceof Element && event.target.closest(".island__header");
      if (mode !== "expanded" || (event.ctrlKey ? !enabled : !headerEnabled || !overHeader)) {
        gesture = IDLE_WHEEL_GESTURE;
        return;
      }
      event.preventDefault();
      if (event.deltaY === 0) return;
      const notch = event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL || Math.abs(event.deltaY) >= WHEEL_SWITCH_THRESHOLD;
      const motion = feedWheelGesture(gesture, event.deltaY, performance.now());
      gesture = motion.gesture;
      const step = notch ? (event.deltaY > 0 ? 1 : -1) : motion.step;
      if (renderedPage !== page) requestedPage = undefined;
      renderedPage = page;
      if (step === 0) return;
      const next = nextWheelPage(pages, requestedPage ?? page, step);
      if (next) {
        requestedPage = next;
        onPageChange(next);
      }
    };
    window.addEventListener("wheel", handleWheel, { passive: false });
    return () => window.removeEventListener("wheel", handleWheel);
  }, [options.enabled, options.headerEnabled, options.mode]);
}
