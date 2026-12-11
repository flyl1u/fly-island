import { useEffect } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { useNativePlugins } from "../../features/plugins/native";
import { configureWindowTopmost } from "../../features/window-topmost/api";
import { useWindowTopmostPreferences } from "../../features/window-topmost/preferences";

export function useIslandWindowTopmost() {
  const enabled = useNativePlugins()["window-topmost"];
  const preferences = useWindowTopmostPreferences();
  useEffect(() => {
    if (!isTauri()) return;
    void configureWindowTopmost(enabled, preferences).catch((error: unknown) => {
      console.warn("Could not configure Always On Top", error);
    });
  }, [enabled, preferences]);
}
