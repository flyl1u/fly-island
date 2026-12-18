import { holdIslandPicker } from "./islandPicker";

/** After the window regains focus, wait briefly for a late change/cancel before releasing. */
const FOCUS_SETTLE_MS = 400;
/** Hard stop so a missing close event can never hold the island's picker lock forever. */
const MAX_HOLD_MS = 5 * 60_000;
/** The click/key that opened the dialog can still settle on the page for a moment. */
const INTERACT_GRACE_MS = 200;

export type NativePickerCloseReason = "commit" | "cancel" | "focus" | "interact" | "timeout" | "manual";

/**
 * Holds the island open while a native picker owned by `control` (file chooser, colour dialog,
 * …) is up: OS dialogs take the window's focus and the cursor leaves the island, which would
 * otherwise collapse it and unmount the form before the picked value arrives. Releases on the
 * control's change/cancel, on the next interaction after the dialog has closed, after the
 * window regains focus and a short settle, or on timeout.
 */
export function holdNativePicker(
  control: HTMLElement,
  onClose?: (reason: NativePickerCloseReason) => void,
): (reason?: NativePickerCloseReason) => void {
  const releaseLock = holdIslandPicker();
  const openedAt = Date.now();
  let closed = false;
  let focusTimer: number | undefined;
  let safetyTimer: number | undefined;

  const close = (reason: NativePickerCloseReason = "manual") => {
    if (closed) return;
    closed = true;
    window.clearTimeout(focusTimer);
    window.clearTimeout(safetyTimer);
    control.removeEventListener("change", onChange);
    control.removeEventListener("cancel", onCancel);
    window.removeEventListener("focus", onFocus);
    window.removeEventListener("pointerdown", onInteract, true);
    window.removeEventListener("keydown", onInteract, true);
    releaseLock();
    onClose?.(reason);
  };
  const onChange = () => close("commit");
  const onCancel = () => close("cancel");
  // A dialog's own input never reaches the page; the first page interaction after it has gone
  // means the dialog is closed even on webviews that report no cancel event and no focus return.
  const onInteract = () => {
    if (Date.now() - openedAt < INTERACT_GRACE_MS) return;
    close("interact");
  };
  const onFocus = () => {
    window.clearTimeout(focusTimer);
    focusTimer = window.setTimeout(() => close("focus"), FOCUS_SETTLE_MS);
  };

  control.addEventListener("change", onChange);
  control.addEventListener("cancel", onCancel);
  window.addEventListener("focus", onFocus);
  window.addEventListener("pointerdown", onInteract, true);
  window.addEventListener("keydown", onInteract, true);
  safetyTimer = window.setTimeout(() => close("timeout"), MAX_HOLD_MS);
  return close;
}
