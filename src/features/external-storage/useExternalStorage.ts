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

    // Coming back from Explorer is the moment the folder contents and the
    // clipboard may both have changed: files pasted out of the island are gone,
    // and files copied in Explorer are now available to paste here.
    //
    // Only a real activation counts. Listening to `pointerenter` made every
    // mouse pass over the collapsed island enumerate the drives and read the
    // clipboard, which is both slow and a reason for the clipboard to be busy
    // when something else needs it.
    const refresh = () => {
      if (document.visibilityState === "hidden") return;
      void refreshDevices();
      void refreshClipboard();
      refreshBrowsing();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);

    return () => {
      cancelled = true;
      unlisten?.();
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
      void resetMonitor();
    };
  }, [enabled]);

  // The one-second tick only matters while something is snoozed; with nothing
  // waiting it is a timer that can never change anything.
  useEffect(() => {
    if (!enabled) return;
    let timer: number | null = null;
    const sync = () => {
      const wanted = Object.keys(getExternalStorageState().snoozedUntil).length > 0;
      if (wanted && timer === null) timer = window.setInterval(tickNow, 1000);
      if (!wanted && timer !== null) {
        window.clearInterval(timer);
        timer = null;
      }
    };
    sync();
    const unsubscribe = subscribe(sync);
    return () => {
      unsubscribe();
      if (timer !== null) window.clearInterval(timer);
    };
  }, [enabled]);
}
