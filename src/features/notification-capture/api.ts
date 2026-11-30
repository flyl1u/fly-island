import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
export type AppRule = { appId: string; capture: boolean; captureSound?: string; keywords: string[] };
export type CaptureConfig = { enabled: boolean; captureSound?: string; apps: AppRule[] };
export type Captured = { id: string; appId: string; title: string; body: string; createdAt: number; filtered: boolean };
export const NOTIFICATION_CAPTURE_EVENT = "notification-capture-changed";
export function getCaptureConfig() { return invoke<CaptureConfig | null>("get_notification_capture_config").then((config) => config ?? { enabled: false, captureSound: "off", apps: [] }); }
export function setCaptureConfig(config: CaptureConfig) { return invoke<void>("set_notification_capture_config", { config }); }
export function getCaptured(filtered: boolean) { return invoke<Captured[] | null>("get_captured_notifications", { filtered }).then((items) => items ?? []); }
export function clearFiltered() { return invoke<void>("clear_filtered_notifications"); }
export function removeCaptured(id: string) { return invoke<void>("remove_captured_notification", { id }); }
export function listenCaptureChanged(handler: () => void) { return listen(NOTIFICATION_CAPTURE_EVENT, () => handler()); }
export function importCaptureSound(data: string) { return invoke<void>("import_capture_sound", { data }); }
export function readCaptureSound() { return invoke<string | null>("read_capture_sound"); }

export type AppEntry = { appId: string; name: string };
export function listAppEntries() { return invoke<AppEntry[] | null>("list_notification_app_entries").then((apps) => apps ?? []); }

export function getNotificationHistory() { return invoke<Captured[] | null>("get_notification_history").then((items) => items ?? []); }
export function clearNotificationHistory() { return invoke<void>("clear_notification_history"); }
