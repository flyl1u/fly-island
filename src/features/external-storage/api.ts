import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  ExternalClipboard, ExternalListing, ExternalSnapshot, PasteChoices, PasteOutcome, PastePlan,
} from "./types";

/** Matches notify::CHANGED_EVENT in src-tauri/src/external_storage/notify.rs. */
export const EXTERNAL_STORAGE_CHANGED = "external-storage-changed";

export function startExternalStorageMonitor() {
  return invoke<void>("external_storage_start_monitor");
}

export function stopExternalStorageMonitor() {
  return invoke<void>("external_storage_stop_monitor");
}

export function listExternalDevices() {
  return invoke<ExternalSnapshot>("external_storage_list_devices");
}

export function ejectExternalDevice(deviceId: string) {
  return invoke<void>("external_storage_eject_device", { deviceId });
}

export function listExternalEntries(deviceId: string, path: string) {
  return invoke<ExternalListing>("external_storage_list_entries", { deviceId, path });
}

export function renameExternalEntry(deviceId: string, path: string, newName: string, identity: string) {
  return invoke<void>("external_storage_rename_entry", { deviceId, path, newName, identity });
}

/** `cut` sets Explorer's Preferred DropEffect so a paste moves the files. */
export function copyExternalEntries(deviceId: string, paths: string[], cut: boolean, identities: string[]) {
  return invoke<void>("external_storage_copy_entries", { deviceId, paths, cut, identities });
}

/** `permanent` skips the Recycle Bin, which is what Shift+Delete asks for. */
export function deleteExternalEntries(deviceId: string, paths: string[], permanent: boolean, identities: string[]) {
  return invoke<void>("external_storage_delete_entries", { deviceId, paths, permanent, identities });
}

/**
 * Shell icons per key (`__folder__`, `__file__` or a bare extension) as PNG data
 * URLs. Keys Windows cannot resolve are missing from the map.
 */
export function listExternalFileIcons(keys: string[]) {
  return invoke<Record<string, string>>("external_storage_file_icons", { keys });
}

/** Reports the name clashes first, so the island can ask before anything is written. */
export function planExternalPaste(deviceId: string, path: string, copySuffix: string) {
  return invoke<PastePlan>("external_storage_plan_paste", { deviceId, path, copySuffix });
}

/**
 * Pastes the clipboard's file list into `path`; a cut clipboard moves instead of copies.
 * `choices` carries the answers from the clash dialog, keyed by source path.
 */
export function pasteExternalEntries(
  deviceId: string, path: string, choices: PasteChoices, copySuffix: string, planId: string,
) {
  return invoke<PasteOutcome>("external_storage_paste_entries", { deviceId, path, choices, copySuffix, planId });
}

export function readExternalClipboard() {
  return invoke<ExternalClipboard>("external_storage_clipboard_state");
}

export function openExternalEntry(deviceId: string, path: string, identity: string | null = null) {
  return invoke<void>("external_storage_open_entry", { deviceId, path, identity });
}

export function revealExternalEntry(deviceId: string, path: string, identity: string) {
  return invoke<void>("external_storage_reveal_entry", { deviceId, path, identity });
}

/** Native OLE drag out of the island; resolves when the drop or cancellation ends. */
export function startExternalStorageDrag(deviceId: string, paths: string[], identities: string[]) {
  return invoke<void>("external_storage_start_drag", { deviceId, paths, identities });
}

export function listenExternalStorageChanged(handler: (snapshot: ExternalSnapshot) => void): Promise<UnlistenFn> {
  return listen<ExternalSnapshot>(EXTERNAL_STORAGE_CHANGED, ({ payload }) => handler(payload));
}
