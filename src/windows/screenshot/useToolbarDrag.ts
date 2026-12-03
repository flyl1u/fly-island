import { useCallback, useRef, useState, type PointerEvent } from "react";
import { clampToViewport } from "./toolbarPlacement";

export type ToolbarPosition = { x: number; y: number };
type DragOrigin = { pointerId: number; x: number; y: number; left: number; top: number; width: number; height: number };

const INTERACTIVE = "button, input, select, textarea, label, a";

/** Drags the floating toolbar via its grip handle or non-interactive bar space, clamped inside the viewport. */
export function useToolbarDrag() {
  const [position, setPosition] = useState<ToolbarPosition | null>(null);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<DragOrigin | null>(null);

  const reset = useCallback(() => {
    drag.current = null;
    setDragging(false);
    setPosition(null);
  }, []);

  const down = useCallback((event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    if (event.target instanceof Element && event.target.closest(INTERACTIVE)) return;
    event.preventDefault();
    event.stopPropagation();
    const box = event.currentTarget.getBoundingClientRect();
    drag.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: box.left,
      top: box.top,
      width: box.width,
      height: box.height,
    };
    setDragging(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointer events in tests may not register an active pointer id.
    }
  }, []);

  const move = useCallback((event: PointerEvent<HTMLElement>) => {
    const origin = drag.current;
    if (!origin || origin.pointerId !== event.pointerId) return;
    event.stopPropagation();
    setPosition({
      x: clampToViewport(origin.left + event.clientX - origin.x, origin.width, window.innerWidth),
      y: clampToViewport(origin.top + event.clientY - origin.y, origin.height, window.innerHeight),
    });
  }, []);

  const up = useCallback((event: PointerEvent<HTMLElement>) => {
    if (!drag.current || drag.current.pointerId !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
  }, []);

  return { position, dragging, reset, down, move, up };
}

export type ToolbarDragState = ReturnType<typeof useToolbarDrag>;
