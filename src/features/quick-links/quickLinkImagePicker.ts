import { holdIslandPicker } from "../../lib/islandPicker";

/** After the dialog hands focus back, wait briefly for a change event before treating it as cancelled. */
const FOCUS_SETTLE_MS = 400;
/** Hard stop so a missing close event can never keep the island's picker hold forever. */
const SAFETY_MS = 5 * 60_000;

/**
 * Opens the native image chooser while holding the island's picker lock: the dialog takes focus
 * and the cursor leaves the island, and without the hold the island collapsed and unmounted the
 * editor before the chosen file's change event arrived. Resolves with the picked file, or null
 * when the dialog was cancelled or closed without a choice.
 */
export function pickQuickLinkImage(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.hidden = true;
    input.setAttribute("aria-hidden", "true");
    input.style.display = "none";
    document.body.appendChild(input);
    const release = holdIslandPicker();
    let settled = false;
    let focusTimer: number | undefined;
    let safetyTimer: number | undefined;

    const finish = (file: File | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(focusTimer);
      window.clearTimeout(safetyTimer);
      input.removeEventListener("change", onChange);
      input.removeEventListener("cancel", onCancel);
      window.removeEventListener("focus", onFocus);
      input.remove();
      release();
      resolve(file);
    };
    const onChange = () => finish(input.files?.[0] ?? null);
    const onCancel = () => finish(null);
    // Webviews that do not emit "cancel" still return focus when the dialog closes; give a
    // late change event a moment to arrive first so a picked file is never dropped.
    const onFocus = () => {
      window.clearTimeout(focusTimer);
      focusTimer = window.setTimeout(() => finish(null), FOCUS_SETTLE_MS);
    };

    input.addEventListener("change", onChange);
    input.addEventListener("cancel", onCancel);
    window.addEventListener("focus", onFocus);
    safetyTimer = window.setTimeout(() => finish(null), SAFETY_MS);
    try {
      input.click();
    } catch {
      finish(null);
    }
  });
}
