import { clamp } from "../../utils/number.ts";
import type { ClipboardHistorySettings, ClipboardHistorySnapshot } from "./api";
import { DEFAULT_CLIPBOARD_SHORTCUT, normalizeClipboardShortcut } from "./shortcut.ts";

export const DEFAULT_CLIPBOARD_HISTORY: ClipboardHistorySnapshot = {
  settings: {
    enabled: true,
    captureImages: true,
    maxItems: 30,
    shortcut: DEFAULT_CLIPBOARD_SHORTCUT,
    shortcutEnabled: true,
    smartSlice: true,
    smartSliceMaxHeight: 2000,
  },
  items: [],
};

export function normalizeClipboardSettings(
  settings: ClipboardHistorySettings,
): ClipboardHistorySettings {
  return {
    ...settings,
    maxItems: clamp(Number.isFinite(settings.maxItems) ? Math.round(settings.maxItems) : 30, 5, 500),
    shortcut: normalizeClipboardShortcut(settings.shortcut),
    shortcutEnabled: settings.shortcutEnabled !== false,
    smartSlice: settings.smartSlice !== false,
    smartSliceMaxHeight: clamp(Number.isFinite(settings.smartSliceMaxHeight ?? 2000) ? Math.round(settings.smartSliceMaxHeight ?? 2000) : 2000, 200, 20000),
  };
}
