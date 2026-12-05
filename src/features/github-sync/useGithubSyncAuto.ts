import { useEffect } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { collectConfigStorage } from "../config-transfer";
import { autoTickGithubSync, getGithubSync } from "./api";

const TICK_MS = 60_000;

/** The island window runs the periodic backup; Rust decides whether an interval has passed. */
export function useGithubSyncAuto() {
  useEffect(() => {
    if (!isTauri()) return;
    let stopped = false;
    let timer = 0;
    const tick = async () => {
      try {
        const view = await getGithubSync();
        if (!stopped && view.configured && view.auto) {
          await autoTickGithubSync(collectConfigStorage(view.includeClipboardHistory));
        }
      } catch (error) {
        console.error("GitHub sync failed", error);
      }
      if (!stopped) timer = window.setTimeout(tick, TICK_MS);
    };
    timer = window.setTimeout(tick, 20_000);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, []);
}
