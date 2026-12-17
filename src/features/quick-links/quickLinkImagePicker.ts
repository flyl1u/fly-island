import { holdNativePicker } from "../../lib/nativePickerHold";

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
    let file: File | null = null;
    const close = holdNativePicker(input, (reason) => {
      if (reason === "commit") file = input.files?.[0] ?? null;
      input.remove();
      resolve(file);
    });
    try {
      input.click();
    } catch {
      close("cancel");
    }
  });
}
