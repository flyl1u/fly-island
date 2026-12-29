import type { ExternalStorageText } from "../../i18n/sections/externalStorage.ts";

export function diskErrorText(error: string | null, t: ExternalStorageText): string | null {
  switch (error) {
    case "DISK_REMOVE_WITH_WINDOWS": return t.removeWithWindows;
    case "DISK_LOCAL_ROOT": return t.localRoot;
    case "DISK_CUT_IN_EXPLORER": return t.cutInExplorer;
    case "DISK_DELETE_IN_EXPLORER": return t.deleteInExplorer;
    default: return error;
  }
}

/** Mirrors src-tauri/src/external_storage/devices.rs and entries.rs. */
export type ExternalDeviceKind = "flash" | "card" | "drive";

export type ExternalDevice = {
  id: string;
  letter: string;
  root: string;
  label: string;
  /** What the volume is, so the island can draw a stick, a card or a disk. */
  kind: ExternalDeviceKind;
  serial: number;
  totalBytes: number;
  freeBytes: number;
};

export type ExternalSnapshot = { devices: ExternalDevice[] };

export type ExternalEntry = {
  /** Relative to the volume root, with `/` separators. */
  path: string;
  identity: string | null;
  name: string;
  isDir: boolean;
  size: number;
  /** Unix milliseconds. */
  modified: number;
};

/** Mirrors entries::ExternalListing: the cap is visible instead of silent. */
export type ExternalListing = {
  entries: ExternalEntry[];
  truncated: boolean;
};

/** How the file list is drawn. */
export type ExternalView = "list" | "icons";

export const EXTERNAL_VIEWS = ["list", "icons"] as const;

/** What the list is ordered by; the direction lives in `ExternalPreferences.sortAsc`. */
export type ExternalSortKey = "name" | "modified" | "size";

export const EXTERNAL_SORT_KEYS = ["name", "modified", "size"] as const;

export type ExternalPreferences = {
  /** Minutes offered by the snooze button. */
  snoozeMinutes: number;
  autoOpen: boolean;
  maxRows: number;
  view: ExternalView;
  sortKey: ExternalSortKey;
  sortAsc: boolean;
};

/** A short confirmation shown inside the panel after a file action succeeds. */
export type ExternalNotice = {
  /** Bumped on every notice so the same message replays its animation. */
  token: number;
  kind: "copy" | "cut" | "paste" | "rename" | "delete" | "purge" | "eject";
  /** How many entries the action touched; 1 for single-item actions. */
  count: number;
  /** Entries left alone, e.g. same-named items the user chose to skip. */
  skipped: number;
  /** Entries whose completion requires manual verification. */
  partial: number;
};

/** What the Windows clipboard currently offers, mirrored from paste.rs. */
export type ExternalClipboard = {
  count: number;
  /** True when the clipboard was filled by Cut, so a paste moves the files. */
  cut: boolean;
};

/** Mirrors paste::ItemResult. Recovery paths may be candidates after an I/O failure. */
export type PasteResult = {
  source: string;
  target: string;
  status: "copied" | "moved" | "skipped" | "pending" | "check";
  backup: string | null;
  staging: string | null;
  error: string | null;
};

/** Mirrors paste::PasteOutcome. */
export type PasteOutcome = {
  results: PasteResult[];
  copied: number;
  moved: number;
  skipped: number;
  /** Entries whose completion requires manual verification. */
  partial: number;
};

/** One name clash, mirrored from paste::PasteConflict. */
export type PasteConflict = {
  /** Absolute source path; the key its answer is sent back under. */
  source: string;
  name: string;
  isDir: boolean;
  /** 0 for folders. */
  size: number;
  targetSize: number;
  canReplace: boolean;
  /** The name "save as a copy" would create. */
  copyName: string;
};

/** Mirrors paste::PastePlan: what a paste would do before anything is written. */
export type PastePlan = {
  planId: string;
  items: number;
  cut: boolean;
  conflicts: PasteConflict[];
};

/** Overwrite the device copy, leave it alone, or keep both under a suffixed name. */
export type ConflictAction = "replace" | "skip" | "copy";

/** Source path -> answer, sent to the host with the paste. */
export type PasteChoices = Record<string, ConflictAction>;

export const DEFAULT_EXTERNAL_PREFERENCES: ExternalPreferences = {
  snoozeMinutes: 5,
  autoOpen: true,
  maxRows: 8,
  view: "list",
  sortKey: "name",
  sortAsc: true,
};

export const SNOOZE_OPTIONS = [1, 3, 5, 10, 30] as const;

/** `12-07 18:24`, the way Explorer writes "Date modified" in a narrow column. */
export function formatExternalStamp(ms: number, locale: string): string {
  if (!Number.isFinite(ms) || ms <= 0) return "";
  try {
    return new Intl.DateTimeFormat(locale, {
      month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    }).format(new Date(ms));
  } catch {
    return "";
  }
}

export function formatExternalSize(bytes: number, locale: string): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** index;
  const digits = index === 0 || value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(value)} ${units[index]}`;
}

/**
 * What the island calls a volume: its own label, else the type name. The drive
 * letter is appended on the landing cards, next to this title.
 */
export function deviceTitle(
  device: Pick<ExternalDevice, "label" | "kind" | "letter">,
  kinds: Record<ExternalDeviceKind, string>,
): string {
  return device.label || kinds[device.kind] || device.letter;
}

/**
 * Extensions that run code when opened. A program on a card is a real attack
 * vector, so opening one asks first.
 */
const RISKY_EXTENSIONS = [
  ".exe", ".msi", ".bat", ".cmd", ".com", ".ps1", ".psm1", ".vbs", ".vbe", ".js", ".jse",
  ".wsf", ".scr", ".lnk", ".url", ".cpl", ".pif", ".scf", ".msc", ".mmc", ".chm", ".jar",
  ".reg", ".hta", ".appx", ".msix", ".application",
];

export function isRiskyFile(name: string): boolean {
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return false;
  return RISKY_EXTENSIONS.includes(name.slice(dot).toLowerCase());
}

/** Cache key for a shell icon: a folder, a bare extension, or the generic file icon. */
export function iconKeyFor(entry: Pick<ExternalEntry, "name" | "isDir">): string {
  if (entry.isDir) return "__folder__";
  const dot = entry.name.lastIndexOf(".");
  if (dot <= 0) return "__file__";
  const extension = entry.name.slice(dot + 1).toLowerCase();
  return /^[a-z0-9]{1,16}$/.test(extension) ? extension : "__file__";
}
