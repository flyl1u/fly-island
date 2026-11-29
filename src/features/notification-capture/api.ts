import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
export type AppRule = { appId: string; capture: boolean; intercept: boolean; sound: boolean; captureSound?: string; keywords: string[] };
export type CaptureConfig = { enabled: boolean; captureSound?: string; apps: AppRule[] };
export type Captured = { id: string; appId: string; title: string; body: string; createdAt: number; filtered: boolean };
export const NOTIFICATION_CAPTURE_EVENT = "notification-capture-changed";
export function getCaptureConfig() { return invoke<CaptureConfig>("get_notification_capture_config"); }
export function setCaptureConfig(config: CaptureConfig) { return invoke<void>("set_notification_capture_config", { config }); }
export function getCaptured(filtered: boolean) { return invoke<Captured[]>("get_captured_notifications", { filtered }); }
export function clearFiltered() { return invoke<void>("clear_filtered_notifications"); }
export function removeCaptured(id: string) { return invoke<void>("remove_captured_notification", { id }); }
export function listNotificationApps() { return invoke<string[]>("list_notification_apps"); }
export function listKnownApps() { return invoke<string[]>("list_known_notification_apps"); }
export function listenCaptureChanged(handler: () => void) { return listen(NOTIFICATION_CAPTURE_EVENT, () => handler()); }
/** Merge a per-app rule into the LATEST backend config (avoids stale overwrite between switches). */
export async function patchAppRule(appId: string, patch: Partial<AppRule>, enableCapture = false): Promise<CaptureConfig> {
  const config = await getCaptureConfig();
  const existing = config.apps.find((a) => a.appId.toLowerCase() === appId.toLowerCase());
  const base: AppRule = existing ?? { appId, capture: true, intercept: false, sound: true, keywords: [] };
  const merged: AppRule = { ...base, ...patch };
  const apps = existing ? config.apps.map((a) => a.appId === existing.appId ? merged : a) : [...config.apps, merged];
  const next: CaptureConfig = { ...config, enabled: enableCapture ? true : config.enabled, apps };
  await setCaptureConfig(next);
  return next;
}
export function importCaptureSound(data: string) { return invoke<void>("import_capture_sound", { data }); }
export function readCaptureSound() { return invoke<string | null>("read_capture_sound"); }

export type AppEntry = { appId: string; name: string };
export function listAppEntries() { return invoke<AppEntry[]>("list_notification_app_entries"); }

export function getNotificationHistory() { return invoke<Captured[]>("get_notification_history"); }
export function clearNotificationHistory() { return invoke<void>("clear_notification_history"); }
