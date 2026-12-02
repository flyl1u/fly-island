import { useRef, useState, type CSSProperties, type PointerEvent } from "react";

/** Only the grip drags: buttons, inputs and selection handles retain their normal behavior. */
export function useToolbarDrag() {
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number; width: number; height: number } | null>(null);
  return {
    reset: () => setPosition(null),
    style: position ? { left: position.x, top: position.y, right: "auto", bottom: "auto" } as CSSProperties : {},
    down: (event: PointerEvent<HTMLButtonElement>) => {
      event.preventDefault(); event.stopPropagation();
      const box = event.currentTarget.closest(".screenshot-rows")!.getBoundingClientRect();
      drag.current = { x: event.clientX, y: event.clientY, left: box.left, top: box.top, width: box.width, height: box.height };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    move: (event: PointerEvent<HTMLButtonElement>) => {
      const origin = drag.current;
      if (origin) setPosition({ x: Math.max(0, Math.min(innerWidth - origin.width, origin.left + event.clientX - origin.x)),
        y: Math.max(0, Math.min(innerHeight - origin.height, origin.top + event.clientY - origin.y)) });
    },
    up: () => { drag.current = null; },
  };
}
