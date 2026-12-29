import { invoke } from "@tauri-apps/api/core";
import {
  copyExternalEntries, deleteExternalEntries, listExternalEntries, listExternalFileIcons,
  openExternalEntry, pasteExternalEntries, planExternalPaste, readExternalClipboard,
  renameExternalEntry, revealExternalEntry, startExternalStorageDrag,
} from "../external-storage/api.ts";
import type { LocalSnapshot } from "./types.ts";

/**
 * Local disk browsing reuses the exact same host commands as external storage,
 * with `local-*` ids resolved by `local_disk` / `devices::device_by_id`.
 * That keeps path confinement, clipboard and Recycle Bin behavior identical.
 */
export function listLocalDrives() {
  return invoke<LocalSnapshot>("local_disk_list_drives");
}

export function openLocalDrive(letter: string, deviceId: string) {
  return invoke<void>("local_disk_open_drive", { letter, deviceId });
}

export const listLocalEntries = listExternalEntries;
export const listLocalFileIcons = listExternalFileIcons;
export const renameLocalEntry = renameExternalEntry;
export const copyLocalEntries = copyExternalEntries;
export const deleteLocalEntries = deleteExternalEntries;
export const planLocalPaste = planExternalPaste;
export const pasteLocalEntries = pasteExternalEntries;
export const readLocalClipboard = readExternalClipboard;
export const openLocalEntry = openExternalEntry;
export const revealLocalEntry = revealExternalEntry;
export const startLocalDrag = startExternalStorageDrag;
