import { useEffect, useSyncExternalStore } from "react";
import { listenExternalStorageChanged, startExternalStorageMonitor } from "./api";
import {
  applySnapshot, getExternalStorageServerState, getExternalStorageState, markConnected,
  refreshBrowsing, refreshClipboard, refreshDevices, resetMonitor, subscribe, tickNow,
} from "./store";

/** State for the island panel and the settings page. */
export function useExternalStorage() {
  return useSyncExternalStore(subscribe, getExternalStorageState, getExternalStorageServerState);
}

/**
 * Owns the native listener. Called once from the island, only while the plugin is installed and
 * enabled; everything stays inert for users who never installed it.
 */
export function useExternalStorageWatcher(enabled: boolean) {
  useEffect(() => {
    if (!enabled) {
      void resetMonitor();
      return;
    }
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void listenExternalStorageChanged((snapshot) => applySnapshot(snapshot))
      .then((stop) => {
        if (cancelled) stop();
        else unlisten = stop;
      })
      .catch(() => {});
    void startExternalStorageMonitor()
      .then(() => { if (!cancelled) { markConnected(); void refreshDevices(); } })
      .catch(() => {});
    const timer = window.setInterval(tickNow, 1000);
    // Coming back from Explorer is the moment the folder contents and the
    // clipboard may both have changed: files pasted out of the island are gone,
    // and files copied in Explorer are now available to paste here.
    const refresh = () => {
      void refreshDevices();
      void refreshClipboard();
      refreshBrowsing();
    };
    window.addEventListener("focus", refresh);
    document.documentElement.addEventListener("pointerenter", refresh);
    return () => {
      cancelled = true;
      unlisten?.();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.documentElement.removeEventListener("pointerenter", refresh);
      void resetMonitor();
    };
  }, [enabled]);
}
