import {
  useCallback, useEffect, useLayoutEffect, useRef, useState,
  type DragEvent as ReactDragEvent, type PointerEvent as ReactPointerEvent,
} from "react";

const HOLD_MS = 280;
/** Moving further than this starts the drag at once, so a mouse drag never waits for the hold. */
const DRAG_THRESHOLD = 5;
/** Width of the floating tile that follows the pointer and the half-height of its icon box. */
const GHOST_WIDTH = 72;
const GHOST_ICON_HALF = 28;

type Slot = { left: number; top: number; right: number; bottom: number; cx: number; cy: number };

/** A group pill under the grid; releasing a dragged tile over another tab files it there. */
type TabTarget = {
  id: string;
  active: boolean;
  left: number;
  top: number;
  right: number;
  bottom: number;
};

type Press = {
  id: string;
  pointerId: number;
  target: HTMLElement;
  startX: number;
  startY: number;
  /** Latest pointer position while the gesture runs. */
  x: number;
  y: number;
  /** Where the pointer sits inside the floating tile, so the icon does not jump under it. */
  offsetX: number;
  offsetY: number;
  timer: number;
  dragging: boolean;
  /** Grid positions measured once when the drag starts; a slot's geometry never changes. */
  slots: Slot[] | null;
  /** Tab pills of the island, measured with the grid; the active tab is not a drop target. */
  tabTargets: TabTarget[] | null;
  /** Id of the non-active tab under the pointer right now, if any. */
  overTabId: string | null;
};

type SlotRow = {
  top: number;
  bottom: number;
  items: { index: number; left: number; right: number }[];
};

function groupRows(slots: readonly Slot[]): SlotRow[] {
  const rows: SlotRow[] = [];
  slots.forEach((slot, index) => {
    const row = rows.find((item) => Math.abs(item.top - slot.top) < 4);
    const item = { index, left: slot.left, right: slot.right };
    if (row) {
      row.items.push(item);
      row.bottom = Math.max(row.bottom, slot.bottom);
    } else {
      rows.push({ top: slot.top, bottom: slot.bottom, items: [item] });
    }
  });
  rows.sort((a, b) => a.top - b.top);
  for (const row of rows) row.items.sort((a, b) => a.left - b.left);
  return rows;
}

/** Which grid slot is under the pointer; gaps between tiles resolve to the nearest row and column. */
function slotIndexAt(slots: readonly Slot[], x: number, y: number): number {
  const rows = groupRows(slots);
  if (rows.length === 0) return -1;
  let row = rows[0];
  let rowDistance = Number.POSITIVE_INFINITY;
  for (const candidate of rows) {
    const distance = y < candidate.top
      ? candidate.top - y
      : y > candidate.bottom ? y - candidate.bottom : 0;
    if (distance < rowDistance) {
      rowDistance = distance;
      row = candidate;
    }
    if (distance === 0) break;
  }
  let item = row.items[0];
  let itemDistance = Number.POSITIVE_INFINITY;
  for (const candidate of row.items) {
    const distance = x < candidate.left
      ? candidate.left - x
      : x > candidate.right ? x - candidate.right : 0;
    if (distance < itemDistance) {
      itemDistance = distance;
      item = candidate;
    }
    if (distance === 0) break;
  }
  return item.index;
}

/** The tab pill under the pointer, so a dragged tile can be dropped into another group. */
function tabAt(tabs: readonly TabTarget[] | null, x: number, y: number): TabTarget | null {
  if (!tabs) return null;
  for (const tab of tabs) {
    if (x >= tab.left && x <= tab.right && y >= tab.top && y <= tab.bottom) return tab;
  }
  return null;
}

/**
 * Press and hold (or, with a mouse, simply move while pressed) a tile on the island, then drag
 * the floating copy onto another tile to move it there. Only active while the order lock is open;
 * a short press stays a plain click. Once the hold or threshold has started, the click that ends
 * the gesture is swallowed so releasing never opens the link.
 *
 * Pointer move/up listeners live on the window for the duration of the gesture. The grid reorders
 * React nodes while dragging, and pointer capture held by a node would be dropped as it moves.
 */
export function useQuickLinkDrag(
  enabled: boolean,
  ids: readonly string[],
  onMove: (id: string, toIndex: number) => void,
  onMoveToTab?: (id: string, tabId: string) => void,
) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const press = useRef<Press | null>(null);
  const dragged = useRef(false);
  const ghostRef = useRef<HTMLDivElement | null>(null);
  const cleanup = useRef<(() => void) | null>(null);
  /** Grid positions taken just before a reorder, so tiles that moved can glide into their new slot. */
  const flipFrom = useRef<Map<string, DOMRect> | null>(null);
  const gridRef = useRef<HTMLElement | null>(null);
  const idsRef = useRef(ids);
  const moveRef = useRef(onMove);
  const moveToTabRef = useRef(onMoveToTab);
  idsRef.current = ids;
  moveRef.current = onMove;
  moveToTabRef.current = onMoveToTab;

  const detach = useCallback(() => {
    cleanup.current?.();
    cleanup.current = null;
  }, []);

  const placeGhost = useCallback((current: Press) => {
    const ghost = ghostRef.current;
    if (!ghost) return;
    ghost.style.transform = `translate3d(${current.x - current.offsetX}px, ${current.y - current.offsetY}px, 0)`;
  }, []);

  // The ghost element only exists after the dragging state renders; put it under the pointer then.
  useLayoutEffect(() => {
    if (draggingId && press.current) placeGhost(press.current);
  }, [draggingId, placeGhost]);

  /** Current resting rects of every tile, with any running dodge animation cleared first. */
  const snapshotTiles = useCallback(() => {
    const rects = new Map<string, DOMRect>();
    const grid = gridRef.current;
    if (!grid || !grid.isConnected) return rects;
    for (const tile of grid.querySelectorAll<HTMLElement>(".quick-links-tile")) {
      const id = tile.dataset.quickLinkId;
      if (!id) continue;
      tile.getAnimations?.().forEach((animation) => animation.cancel());
      rects.set(id, tile.getBoundingClientRect());
    }
    return rects;
  }, []);

  // FLIP: after the order changes, every tile that changed slot starts from its previous offset
  // and eases back to zero, so its neighbours slide aside instead of jumping.
  useLayoutEffect(() => {
    const before = flipFrom.current;
    flipFrom.current = null;
    if (!before || before.size === 0) return;
    const grid = gridRef.current;
    if (!grid || !grid.isConnected) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    for (const tile of grid.querySelectorAll<HTMLElement>(".quick-links-tile")) {
      const id = tile.dataset.quickLinkId;
      const previous = id ? before.get(id) : undefined;
      if (!previous || typeof tile.animate !== "function") continue;
      const next = tile.getBoundingClientRect();
      const dx = previous.left - next.left;
      const dy = previous.top - next.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      tile.animate(
        [{ transform: `translate3d(${dx}px, ${dy}px, 0)` }, { transform: "translate3d(0, 0, 0)" }],
        { duration: 190, easing: "cubic-bezier(0.22, 0.8, 0.28, 1)" },
      );
    }
  }, [ids]);

  const beginDrag = useCallback((current: Press) => {
    if (current.dragging) return;
    current.dragging = true;
    dragged.current = true;
    const grid = current.target.closest<HTMLElement>(".quick-links-island__grid");
    gridRef.current = grid;
    if (grid) {
      current.slots = [...grid.children].map((child) => {
        const rect = child.getBoundingClientRect();
        return {
          left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom,
          cx: rect.left + rect.width / 2, cy: rect.top + rect.height / 2,
        };
      });
    }
    const scope = current.target.closest<HTMLElement>(".quick-links-island") ?? document;
    current.tabTargets = [...scope.querySelectorAll<HTMLElement>("[data-quick-link-tab-id]")]
      .filter((tab) => Boolean(tab.dataset.quickLinkTabId))
      .map((tab) => {
        const rect = tab.getBoundingClientRect();
        return {
          id: tab.dataset.quickLinkTabId!,
          active: tab.getAttribute("aria-selected") === "true",
          left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom,
        };
      });
    setDraggingId(current.id);
  }, []);

  const finish = useCallback(() => {
    const current = press.current;
    press.current = null;
    detach();
    if (!current) return;
    window.clearTimeout(current.timer);
    current.overTabId = null;
    setDropTargetId(null);
    if (current.dragging) {
      dragged.current = true;
      window.setTimeout(() => { dragged.current = false; }, 0);
      setDraggingId(null);
    }
  }, [detach]);

  // Locking the order while a press or drag is running cancels it and drops the floating tile.
  useEffect(() => {
    if (enabled) return;
    const current = press.current;
    if (!current) return;
    window.clearTimeout(current.timer);
    press.current = null;
    detach();
    setDraggingId(null);
    setDropTargetId(null);
  }, [detach, enabled]);

  useEffect(() => () => {
    const current = press.current;
    if (current?.dragging) return;
    if (current) window.clearTimeout(current.timer);
    press.current = null;
    detach();
  }, [detach]);

  const tileProps = (id: string) => ({
    onPointerDown(event: ReactPointerEvent<HTMLElement>) {
      if (!enabled || event.button !== 0) return;
      const target = event.currentTarget;
      const box = target.getBoundingClientRect();
      const startX = event.clientX;
      const startY = event.clientY;
      const current: Press = {
        id,
        pointerId: event.pointerId,
        target,
        startX,
        startY,
        x: startX,
        y: startY,
        offsetX: startX - (box.left + box.width / 2) + GHOST_WIDTH / 2,
        offsetY: startY - (box.top + box.height / 2) + GHOST_ICON_HALF,
        timer: 0,
        dragging: false,
        slots: null,
        tabTargets: null,
        overTabId: null,
      };
      const move = (moveEvent: PointerEvent) => {
        const active = press.current;
        if (!active || active.pointerId !== moveEvent.pointerId) return;
        active.x = moveEvent.clientX;
        active.y = moveEvent.clientY;
        if (!active.dragging) {
          if (Math.hypot(active.x - active.startX, active.y - active.startY) < DRAG_THRESHOLD) return;
          window.clearTimeout(active.timer);
          beginDrag(active);
        }
        if (active.dragging) moveEvent.preventDefault();
        placeGhost(active);
        // Over a group pill the tile is on its way into that tab (the active one is a no-op):
        // never treat the pill row as the nearest grid row and reorder underneath it.
        const overPill = tabAt(active.tabTargets, active.x, active.y);
        const overTab = overPill && !overPill.active ? overPill.id : null;
        if (overTab !== active.overTabId) {
          active.overTabId = overTab;
          setDropTargetId(overTab);
        }
        if (overPill) return;
        const slots = active.slots;
        if (!slots) return;
        const currentIndex = idsRef.current.indexOf(id);
        const targetIndex = slotIndexAt(slots, active.x, active.y);
        if (currentIndex < 0 || targetIndex < 0 || targetIndex === currentIndex) return;
        const origin = slots[currentIndex];
        const targetSlot = slots[targetIndex];
        // Cross the target's centre along the direction of travel; this keeps neighbouring tiles
        // from flickering back and forth while the pointer rests near a boundary.
        let passed: boolean;
        if (Math.abs(targetSlot.top - origin.top) < 2) {
          passed = targetSlot.left > origin.left ? active.x >= targetSlot.cx : active.x <= targetSlot.cx;
        } else {
          passed = targetSlot.top > origin.top ? active.y >= targetSlot.cy : active.y <= targetSlot.cy;
        }
        if (!passed) return;
        flipFrom.current = snapshotTiles();
        moveRef.current(id, targetIndex);
      };
      const end = (endEvent: PointerEvent) => {
        const active = press.current;
        if (active?.pointerId !== endEvent.pointerId) return;
        // Releasing over another group's pill files the tile into that tab instead of reordering.
        if (active.dragging && active.overTabId) moveToTabRef.current?.(active.id, active.overTabId);
        finish();
      };
      const cancel = () => {
        if (press.current) finish();
      };
      cleanup.current?.();
      window.addEventListener("pointermove", move, { passive: false });
      window.addEventListener("pointerup", end);
      window.addEventListener("pointercancel", cancel);
      window.addEventListener("blur", cancel);
      cleanup.current = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", end);
        window.removeEventListener("pointercancel", cancel);
        window.removeEventListener("blur", cancel);
      };
      current.timer = window.setTimeout(() => beginDrag(current), HOLD_MS);
      press.current = current;
    },
    onDragStart(event: ReactDragEvent<HTMLElement>) {
      // A tile can hold an <img>; stop the browser's native image drag from stealing the gesture.
      event.preventDefault();
    },
  });

  /** Whether the click that just arrived ends a drag and must not open the link. */
  const consumeDragClick = useCallback(() => {
    const swallow = dragged.current;
    dragged.current = false;
    return swallow;
  }, []);

  /** A long press on touch fires contextmenu mid-drag; it belongs to the drag, not the menu. */
  const consumeContextMenu = useCallback(() => press.current !== null, []);

  return { draggingId, dropTargetId, ghostRef, tileProps, consumeDragClick, consumeContextMenu };
}
