import { useEffect, useSyncExternalStore } from "react";
import {
  getLocalDiskServerState, getLocalDiskState, refreshClipboard, refreshDrives, subscribe,
} from "./store.ts";

/** State for the local disk page, its settings and the tab badge. */
export function useLocalDisk() {
  return useSyncExternalStore(subscribe, getLocalDiskState, getLocalDiskServerState);
}

/** Loads the drive list on mount and whenever the island is activated. */
export function useLocalDiskWatcher(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    void refreshDrives();
    void refreshClipboard();
    const refresh = () => {
      if (document.visibilityState === "hidden") return;
      void refreshDrives();
      void refreshClipboard();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [enabled]);
}
