import { useEffect, useState, useSyncExternalStore } from "react";
import { useNativePlugins } from "../plugins";
import {
  OFF_WORK_COUNTDOWN_KEY, loadWorkCountdownSettings, saveWorkCountdownSettings,
} from "./storage.ts";
import type { WorkCountdownSettings } from "./types.ts";

let current: WorkCountdownSettings | null = null;
const listeners = new Set<() => void>();

function snapshot() {
  return current ??= loadWorkCountdownSettings();
}

function reread() {
  const next = loadWorkCountdownSettings();
  if (JSON.stringify(current) === JSON.stringify(next)) return;
  current = next;
  listeners.forEach((listener) => listener());
}

function onStorage(event: StorageEvent) {
  if (event.key === null || event.key === OFF_WORK_COUNTDOWN_KEY) reread();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", reread);
    document.documentElement.addEventListener("pointerenter", reread);
    reread();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", reread);
      document.documentElement.removeEventListener("pointerenter", reread);
    }
  };
}

export function useWorkCountdownSettings() {
  const installed = useNativePlugins().offWorkCountdown;
  const settings = useSyncExternalStore(subscribe, snapshot, snapshot);
  return { installed, settings };
}

/** Settings and a minute-resolution clock; the second-by-second countdown is a leaf hook. */
export function useWorkCountdown(active = true) {
  const preference = useWorkCountdownSettings();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!active) return;
    setNow(new Date());
    const timer = window.setInterval(() => {
      if (!document.hidden) setNow(new Date());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [active]);
  return { ...preference, now };
}

export function setWorkCountdownSettings(update: Partial<WorkCountdownSettings>) {
  const next = { ...snapshot(), ...update };
  const saved = saveWorkCountdownSettings(next);
  reread();
  return saved;
}
