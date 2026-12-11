import { useCallback, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { crossedReorderMidpoint, moveItem } from "../../utils/order.ts";
import { findReorderZone, zoneItems, type ReorderZones } from "./zonedDrop";

/** How far (px) the pointer moves before a press becomes a drag rather than a click. */
const DRAG_THRESHOLD = 4;

type Press<T> = { id: T; x: number; y: number; pointerId: number; dragging: boolean; zone?: string; drop?: { zone: string; before: T | null } };

/**
 * Reordering a row or line of items by dragging one with the pointer. Pointer events, not HTML
 * drag and drop: the island's window takes native file drops, which keeps HTML drags from
 * reaching the page. Each item carries `data-reorder-id` inside `containerRef`; while one is
 * dragged it swaps places as the pointer crosses its neighbours, and `onReorder` gets every new
 * order. A press that moved less than a few pixels stays a click; after a drag, `wasDragged()`
 * is true until that click has passed, so the item's click handler can ignore it.
 */
export function usePointerReorder<T extends string>(
  items: readonly T[],
  onReorder: (next: T[]) => void,
  axis: "x" | "y",
  crossing: "edge" | "midpoint" = "edge",
  zones?: ReorderZones<T>,
) {
  const containerRef = useRef<HTMLElement | null>(null);
  const press = useRef<Press<T> | null>(null);
  const dragged = useRef(false);
  const [draggingId, setDraggingId] = useState<T | null>(null);
  const [dragOverZone, setDragOverZone] = useState<string | null>(null);

  const itemProps = useCallback((id: T) => ({
    "data-reorder-id": id,
    onPointerDown(event: ReactPointerEvent<HTMLElement>) {
      if (event.button !== 0) return;
      dragged.current = false;
      press.current = { id, x: event.clientX, y: event.clientY, pointerId: event.pointerId, dragging: false,
        zone: event.currentTarget.closest<HTMLElement>("[data-reorder-zone]")?.dataset.reorderZone };
    },
  }), []);

  const containerProps = {
    onPointerMove(event: ReactPointerEvent<HTMLElement>) {
      const current = press.current;
      if (!current || current.pointerId !== event.pointerId) return;
      if (event.buttons !== 1) {
        press.current = null;
        dragged.current = false;
        setDraggingId(null);
        setDragOverZone(null);
        return;
      }
      const { id } = current;
      const container = containerRef.current;
      if (!container) return;
      if (!current.dragging) {
        if (Math.hypot(event.clientX - current.x, event.clientY - current.y) < DRAG_THRESHOLD) return;
        current.dragging = true;
        dragged.current = true;
        try {
          // Rows can move or be remounted during reordering. Capture on their stable container.
          container.setPointerCapture(event.pointerId);
        } catch {
          // A pointer that is no longer down cannot be captured; the drag still works without.
        }
        setDraggingId(id);
      }
      const hit = zones ? findReorderZone<T>(container, zones.axes, event.clientX, event.clientY) : null;
      if (zones) {
        current.drop = hit && hit.zone !== current.zone ? { zone: hit.zone, before: hit.before } : undefined;
        setDragOverZone(current.drop?.zone ?? null);
        // Leave the item in its source zone until the pointer is released.
        if (!hit?.container || current.drop) return;
      }
      const others = hit?.container ? zoneItems(hit.container) : [...container.querySelectorAll<HTMLElement>("[data-reorder-id]")];
      const direction = hit && zones ? zones.axes[hit.zone] : axis;
      const at = direction === "x" ? event.clientX : event.clientY;
      const currentIndex = items.indexOf(id);
      // With unequal widths, crossing the middle prevents an item from moving back as its neighbour shifts.
      const target = others.find((element) => {
        const rect = element.getBoundingClientRect();
        if (direction === "grid") return event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
        const start = direction === "x" ? rect.left : rect.top;
        const end = direction === "x" ? rect.right : rect.bottom;
        if (at < start || at > end) return false;
        if (crossing === "edge") return true;
        const targetIndex = items.indexOf(element.dataset.reorderId as T);
        return crossedReorderMidpoint(at, start, end, targetIndex < currentIndex);
      });
      const targetId = target?.dataset.reorderId as T | undefined;
      if (!targetId || targetId === id) return;
      const next = moveItem(items, id, items.indexOf(targetId));
      if (next !== items) onReorder(next);
    },
    onPointerUp(event: ReactPointerEvent<HTMLElement>) {
      const held = press.current;
      if (held?.pointerId !== event.pointerId) return;
      press.current = null;
      setDraggingId(null);
      setDragOverZone(null);
      if (held.dragging && zones && containerRef.current) {
        const hit = findReorderZone<T>(containerRef.current, zones.axes, event.clientX, event.clientY);
        if (hit && hit.zone !== held.zone) zones.onDrop(held.id, hit.zone, hit.before);
      }
      // The click that ends a drag comes in the same task as this; a click after that is a click.
      if (dragged.current) window.setTimeout(() => { dragged.current = false; }, 0);
    },
    onPointerCancel() {
      press.current = null;
      dragged.current = false;
      setDraggingId(null);
      setDragOverZone(null);
    },
    onLostPointerCapture(event: ReactPointerEvent<HTMLElement>) {
      // Some WebView pointer sequences lose capture while the button is still down. The
      // container can keep receiving the drag as long as that same pointer is pressed.
      if (press.current?.pointerId !== event.pointerId || event.buttons === 1) return;
      press.current = null;
      dragged.current = false;
      setDraggingId(null);
      setDragOverZone(null);
    },
  };

  const wasDragged = useCallback(() => dragged.current, []);

  return { containerRef, itemProps, containerProps, draggingId, wasDragged, dragOverZone };
}
