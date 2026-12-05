import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
export type CaptureSoundMode = "agent" | "custom" | "off";
// Config and AppRule in src-tauri/src/notification_capture/mod.rs.
export type AppRule = { appId: string; capture: boolean; captureSound?: CaptureSoundMode; keywords: string[] };
export type CaptureConfig = { enabled: boolean; captureSound: CaptureSoundMode; apps: AppRule[] };
export const DEFAULT_CAPTURE_CONFIG: CaptureConfig = { enabled: false, captureSound: "agent", apps: [] };
export type Captured = { id: string; appId: string; title: string; body: string; createdAt: number; filtered: boolean };
export const NOTIFICATION_CAPTURE_EVENT = "notification-capture-changed";
export async function getCaptureConfig(): Promise<CaptureConfig> {
  const config = await invoke<CaptureConfig | null>("get_notification_capture_config");
  if (!config) return DEFAULT_CAPTURE_CONFIG;
  const { captureSound } = config;
  return { ...config, captureSound: captureSound === "custom" || captureSound === "off" ? captureSound : "agent" };
}
export function setCaptureConfig(config: CaptureConfig) { return invoke<void>("set_notification_capture_config", { config }); }
export function getCaptured(filtered: boolean) { return invoke<Captured[] | null>("get_captured_notifications", { filtered }).then((items) => items ?? []); }
export function clearFiltered() { return invoke<void>("clear_filtered_notifications"); }
export function removeCaptured(id: string) { return invoke<void>("remove_captured_notification", { id }); }
export function listenCaptureChanged(handler: () => void) { return listen(NOTIFICATION_CAPTURE_EVENT, () => handler()); }
export function importCaptureSound(data: string) { return invoke<void>("import_capture_sound", { data }); }
export function readCaptureSound() { return invoke<string | null>("read_capture_sound"); }

export type AppEntry = { appId: string; name: string };
export async function listAppEntries(): Promise<AppEntry[]> {
  const apps = await invoke<AppEntry[] | null>("list_notification_app_entries");
  return (apps ?? []).filter(({ appId }) => appId.trim()).map(({ appId, name }) => ({ appId, name: name.trim() || appId }));
}

export function getNotificationHistory() { return invoke<Captured[] | null>("get_notification_history").then((items) => items ?? []); }
export function clearNotificationHistory() { return invoke<void>("clear_notification_history"); }
