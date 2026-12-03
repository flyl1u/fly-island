import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { placeTooltip } from "./toolbarPlacement";
import "./ScreenshotTooltips.css";

const TOOLTIP_TARGET = "[data-tooltip], button[aria-label], button[title]";

/** One fixed tooltip avoids clipping and stays anchored to each button inside small/high-DPI viewports. */
export function ScreenshotTooltips({ children }: { children: React.ReactNode }) {
  const [hint, setHint] = useState<{ text: string; target: HTMLElement } | null>(null);
  const tipRef = useRef<HTMLSpanElement>(null);

  const show = (target: EventTarget | null) => {
    const node = target instanceof Element ? target.closest<HTMLElement>(TOOLTIP_TARGET) : null;
    if (!node) { setHint(null); return; }
    const text = node.getAttribute("data-tooltip") || node.getAttribute("title") || node.getAttribute("aria-label") || "";
    setHint(text ? { text, target: node } : null);
  };

  useLayoutEffect(() => {
    const tip = tipRef.current;
    if (!hint || !tip || !hint.target.isConnected) return;
    const update = () => {
      if (!hint.target.isConnected) { setHint(null); return; }
      const rect = hint.target.getBoundingClientRect();
      const { left, top, side } = placeTooltip(rect, { width: tip.offsetWidth, height: tip.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight });
      tip.style.left = `${left}px`;
      tip.style.top = `${top}px`;
      tip.dataset.side = side;
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [hint]);

  useEffect(() => {
    if (!hint) return;
    const hide = () => setHint(null);
    window.addEventListener("blur", hide);
    document.addEventListener("pointerleave", hide);
    return () => {
      window.removeEventListener("blur", hide);
      document.removeEventListener("pointerleave", hide);
    };
  }, [hint]);

  return <div
    className="screenshot-tooltip-host"
    onPointerOver={(event) => show(event.target)}
    onPointerOut={(event) => {
      const next = event.relatedTarget;
      if (!(next instanceof Element) || !next.closest(TOOLTIP_TARGET)) setHint(null);
    }}
    onPointerLeave={() => setHint(null)}
    onFocus={(event) => show(event.target)}
    onBlur={() => setHint(null)}
    onPointerDownCapture={() => setHint(null)}
  >
    {children}
    {hint ? <span ref={tipRef} role="tooltip" className="screenshot-tooltip">{hint.text}</span> : null}
  </div>;
}
