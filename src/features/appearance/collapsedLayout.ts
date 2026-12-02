import { normalizeOrder } from "../../utils/order.ts";
import { COLLAPSED_SLOTS } from "./settingsLimits.ts";
import type { CollapsedSlot } from "./types";

/**
 * A saved layout read back. The light was part of the text until 2026-11-19; a layout saved before
 * then gets it just left of the text. The todo icon also starts beside the text, where it was
 * previously drawn, without changing the order of the user's other slots.
 */
export function normalizeCollapsedLayout(value: unknown): CollapsedSlot[] {
  const layout = normalizeOrder(value, COLLAPSED_SLOTS);
  if (!Array.isArray(value)) return layout;
  if (!value.includes("pulse")) {
    layout.splice(layout.indexOf("pulse"), 1);
    layout.splice(layout.indexOf("text"), 0, "pulse");
  }
  if (!value.includes("todoIcon")) {
    layout.splice(layout.indexOf("todoIcon"), 1);
    layout.splice(layout.indexOf("text"), 0, "todoIcon");
  }
  if (!value.includes("centeredClock")) {
    layout.splice(layout.indexOf("centeredClock"), 1);
    layout.splice(layout.indexOf("text") + 1, 0, "centeredClock");
  }
  return layout;
}

/** Beside the text in its default position, the clock keeps its geometric centering. */
export function isCenteredClockPosition(layout: readonly CollapsedSlot[]) {
  return layout[layout.indexOf("text") + 1] === "centeredClock";
}

/** Slots dragged off the island: known ones once each, never the text (the island's open button). */
export function normalizeCollapsedHidden(value: unknown): CollapsedSlot[] {
  if (!Array.isArray(value)) return [];
  return value.filter((slot, index): slot is CollapsedSlot =>
    slot !== "text" && COLLAPSED_SLOTS.includes(slot as CollapsedSlot) && value.indexOf(slot) === index);
}

/**
 * The saved layout after the editor arranged what it shows: the island's slots in `shown` order,
 * then the hidden ones. Slots the editor does not show at all (`absent`: a plugin not installed)
 * keep their saved places, so they come back where they were.
 */
export function placeCollapsedLayout(saved: readonly CollapsedSlot[], shown: readonly CollapsedSlot[], absent: readonly CollapsedSlot[]): CollapsedSlot[] {
  const queue = [...shown, ...saved.filter((slot) => !shown.includes(slot) && !absent.includes(slot))];
  return saved.map((slot) => absent.includes(slot) ? slot : queue.shift() ?? slot);
}

/** What the collapsed island shows, left to right. */
export function visibleCollapsedSlots(layout: readonly CollapsedSlot[], hidden: readonly CollapsedSlot[]): CollapsedSlot[] {
  return layout.filter((slot) => !hidden.includes(slot));
}
