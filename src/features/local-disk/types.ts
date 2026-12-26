/** Mirrors src-tauri/src/local_disk/mod.rs; file types mirror external_storage. */
import type { DiskBus } from "../../i18n/sections/diskManagement.ts";
import type {
  ExternalClipboard, ExternalEntry, ExternalNotice, ExternalSortKey, ExternalView,
  PasteChoices, PasteConflict, PastePlan,
} from "../external-storage/types.ts";

export type { DiskBus };
export type {
  ExternalClipboard, ExternalEntry, ExternalNotice, ExternalSortKey, ExternalView,
  PasteChoices, PasteConflict, PastePlan,
};

export type LocalDrive = {
  id: string;
  letter: string;
  root: string;
  label: string;
  serial: number;
  totalBytes: number;
  freeBytes: number;
  fileSystem: string;
  bus: DiskBus;
};

export type LocalSnapshot = { drives: LocalDrive[] };

export type LocalPreferences = {
  maxRows: number;
  view: ExternalView;
  sortKey: ExternalSortKey;
  sortAsc: boolean;
};

export const DEFAULT_LOCAL_PREFERENCES: LocalPreferences = {
  // Five list rows put the file page at the same island height as the four-card
  // landing page, so switching between them does not make the island jump.
  maxRows: 5,
  view: "list",
  sortKey: "name",
  sortAsc: true,
};

/** Local disk title: the volume's own label, else its drive letter. */
export function driveTitle(drive: LocalDrive): string {
  return drive.label || drive.letter;
}

export function usedPercent(drive: LocalDrive): number {
  if (drive.totalBytes <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round(((drive.totalBytes - drive.freeBytes) / drive.totalBytes) * 100)));
}
