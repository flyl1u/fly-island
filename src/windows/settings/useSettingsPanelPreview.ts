import { useCallback, useEffect, useRef } from "react";
import { isIslandPickerOpen, useIslandPickerOpen } from "../../lib/islandPicker";
import { panelPreviewPage } from "../island/panelPreviewPlan";
import { PREVIEW_IDLE_MS, type PanelPreviewRequest, type RequestPanelPreview } from "./panelPreview";
import { requestPanelPreview } from "./storage";

export function useSettingsPanelPreview(standalone: boolean): RequestPanelPreview {
  const pending = useRef<PanelPreviewRequest | null>(null);
  const sentWidth = useRef<{ mode: PanelPreviewRequest["mode"]; width: number; at: number } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const pointerHeld = useRef(false);
  const pickerOpen = useIslandPickerOpen();

  const schedule = useCallback(() => {
    if (standalone || !pending.current) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (pointerHeld.current || isIslandPickerOpen()) return;
      const panel = document.querySelector(".island--expanded .island-settings");
      const focused = document.activeElement;
      if (panel?.contains(focused) && focused?.matches("textarea, input:not([type=range]):not([type=color]):not([type=checkbox])")) return;
      const next = pending.current;
      pending.current = null;
      if (panel && next) requestPanelPreview(next.mode, { local: true, width: next.width });
    }, 180);
  }, [standalone]);

  useEffect(() => {
    if (standalone) return;
    const hold = () => { pointerHeld.current = true; };
    const release = () => { pointerHeld.current = false; schedule(); };
    window.addEventListener("pointerdown", hold, true);
    window.addEventListener("pointerup", release, true);
    window.addEventListener("pointercancel", release, true);
    window.addEventListener("blur", release);
    window.addEventListener("focusout", schedule);
    return () => {
      window.removeEventListener("pointerdown", hold, true);
      window.removeEventListener("pointerup", release, true);
      window.removeEventListener("pointercancel", release, true);
      window.removeEventListener("blur", release);
      window.removeEventListener("focusout", schedule);
      window.clearTimeout(timer.current);
    };
  }, [schedule, standalone]);

  useEffect(() => { if (!pickerOpen) schedule(); }, [pickerOpen, schedule]);

  return useCallback((mode, width) => {
    if (standalone) {
      const previous = sentWidth.current;
      const now = Date.now();
      if (width !== undefined && previous?.mode === mode && previous.width === width && now - previous.at < PREVIEW_IDLE_MS) return;
      sentWidth.current = width === undefined ? null : { mode, width, at: now };
      requestPanelPreview(mode, { width });
    } else if (!panelPreviewPage(mode)) {
      pending.current = { mode, width };
      schedule();
    }
  }, [schedule, standalone]);
}
