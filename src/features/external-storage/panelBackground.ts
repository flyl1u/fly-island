import type { MouseEvent } from "react";

/** Elements that own their clicks; anything else counts as the panel's background. */
const INTERACTIVE = ".ext-storage-row, .ext-storage-tile, .ext-storage-toolbar, .ext-storage-actions, "
  + ".ext-storage-panel__head, .ext-storage-menu, .ext-storage-conflict, .ext-storage-toast, input, button";

/** True for a click on the panel's own background, not on a row, button or menu. */
export function isPanelBackground(target: EventTarget | null): boolean {
  const node = target instanceof HTMLElement ? target : null;
  return node !== null && node.closest(INTERACTIVE) === null;
}

/**
 * Explorer-style background behaviour shared by both disk-management file pages
 * (local disks and external storage): a single click drops the selection, a
 * double click on empty space goes up one level. At the volume root `goUp`
 * returns to the drive/device landing page, so the two pages stay identical.
 */
export function panelBackgroundHandlers(goUp: () => void, clearSelection: () => void) {
  return {
    onClick: (event: MouseEvent<HTMLElement>) => {
      if (isPanelBackground(event.target)) clearSelection();
    },
    onDoubleClick: (event: MouseEvent<HTMLElement>) => {
      if (!isPanelBackground(event.target)) return;
      clearSelection();
      goUp();
    },
  };
}
