import { useEffect, type RefObject } from "react";
import { refreshPlugins, runPluginAction } from "../plugins";
import type { PluginNoticeReceipt } from "./pluginNoticeReceipt";

/** Called by the rendered notice, after two visible animation frames, never by discovery. */
export function usePluginNoticeReceipt(receipt: PluginNoticeReceipt | null | undefined, visible: boolean, element?: RefObject<HTMLElement | null>) {
  const pluginId = receipt?.pluginId;
  const action = receipt?.action;
  useEffect(() => {
    if (!visible || !pluginId || !action) return;
    let cancelled = false;
    let confirmed = false;
    let frame = 0;
    let timer = 0;
    const attempt = async () => {
      if (cancelled || confirmed || document.visibilityState !== "visible") return;
      if (element && (!element.current || element.current.closest('[aria-hidden="true"], [inert]')
        || !element.current.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))) {
        timer = window.setTimeout(schedule, 100);
        return;
      }
      try {
        await runPluginAction(pluginId, action);
        confirmed = true;
        await refreshPlugins();
      } catch {
        if (!cancelled) timer = window.setTimeout(schedule, 1000);
      }
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      if (!confirmed && document.visibilityState === "visible") frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => { void attempt(); });
      });
    };
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [visible, pluginId, action, element]);
}
