import { useCallback, useRef, type PointerEvent as ReactPointerEvent } from "react";

const EDITABLE = "input, textarea, select, [contenteditable]:not([contenteditable='false'])";
const EXCLUDED_FOR_PLAIN_DRAG = `${EDITABLE}, button:not(.island__open-button, .island__agent-light), a, [data-window-drag='false']`;

/**
 * Starts a native window drag once the primary pointer moves 3px from where
 * it was pressed. The following click can be ignored via `didDragRef`.
 */
export function useWindowDragGesture(disabled: boolean, onWindowDragStart: () => void, requireCtrl = false) {
  const didDragRef = useRef(false);
  const windowDragRef = useRef<{
    pointerId: number;
    captureTarget: Element;
    startX: number;
    startY: number;
  } | null>(null);

  const prepareWindowDrag = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      didDragRef.current = false;
      windowDragRef.current = null;
      if (event.button !== 0 || disabled || (requireCtrl && !event.ctrlKey)) return;

      const target = event.target;
      const excluded = requireCtrl ? EDITABLE : EXCLUDED_FOR_PLAIN_DRAG;
      if (!(target instanceof Element) || target.closest(excluded)) return;

      // Capture on the original target so a Ctrl-click still reaches its control. Keeping the
      // press out of nested gesture handlers lets Ctrl-drag take priority over their own drags.
      const captureTarget = requireCtrl ? target : event.currentTarget;
      if (requireCtrl) event.stopPropagation();
      windowDragRef.current = {
        pointerId: event.pointerId,
        captureTarget,
        startX: event.clientX,
        startY: event.clientY,
      };
      captureTarget.setPointerCapture(event.pointerId);
    },
    [disabled, requireCtrl],
  );

  const handleWindowDragMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const drag = windowDragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      if (disabled || event.buttons !== 1 || (requireCtrl && !event.ctrlKey)) {
        windowDragRef.current = null;
        if (drag.captureTarget.hasPointerCapture(event.pointerId)) {
          drag.captureTarget.releasePointerCapture(event.pointerId);
        }
        return;
      }
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 3) return;

      windowDragRef.current = null;
      didDragRef.current = true;
      if (drag.captureTarget.hasPointerCapture(event.pointerId)) {
        drag.captureTarget.releasePointerCapture(event.pointerId);
      }
      if (requireCtrl) event.stopPropagation();
      event.preventDefault();
      onWindowDragStart();
    },
    [disabled, onWindowDragStart, requireCtrl],
  );

  const cancelWindowDrag = useCallback(() => {
    windowDragRef.current = null;
  }, []);

  return { didDragRef, prepareWindowDrag, handleWindowDragMove, cancelWindowDrag };
}
