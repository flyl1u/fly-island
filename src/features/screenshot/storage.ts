import { readJson, writeJson } from "../../lib/storage.ts";

export const DEFAULT_CAPTURE_ACTIONS = {
  undo: "Ctrl+Z", copy: "Ctrl+C", save: "Ctrl+S", pin: "Ctrl+P", recognize: "Ctrl+O", translate: "Ctrl+Q",
};
export type CaptureAction = keyof typeof DEFAULT_CAPTURE_ACTIONS;
export const CAPTURE_ACTIONS = Object.keys(DEFAULT_CAPTURE_ACTIONS) as CaptureAction[];
export function normalizeCaptureActions(value: unknown): typeof DEFAULT_CAPTURE_ACTIONS {
  const raw = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return Object.fromEntries(CAPTURE_ACTIONS.map((key) => [key,
    typeof raw[key] === "string" && /^(Ctrl|Alt|Shift|Win)\+.{1,60}$/.test(raw[key]) ? raw[key] : DEFAULT_CAPTURE_ACTIONS[key],
  ])) as typeof DEFAULT_CAPTURE_ACTIONS;
}
export const SCREENSHOT_SETTINGS_KEY = "fly-island-screenshot-settings";
export type ScreenshotSettings = {
  shortcutIssue: { shortcut: string; reason: string } | null;
  scrollEnabled: boolean;
  recordingEnabled: boolean;
  recordingShortcut: string;
  recordingFolder: string | null;
  recordingCopyToShelf: boolean;
  actions: typeof DEFAULT_CAPTURE_ACTIONS;
  shortcut: string; shortcutEnabled: boolean; showMagnifier: boolean; windowSnapping: boolean; showHints: boolean;
};
export const DEFAULT_SCREENSHOT_SETTINGS: ScreenshotSettings = {
  scrollEnabled: true,
  recordingEnabled: true,
  recordingShortcut: "",
  recordingFolder: null,
  recordingCopyToShelf: true,
  actions: { ...DEFAULT_CAPTURE_ACTIONS },
  shortcutIssue: null, shortcut: "Alt+A", shortcutEnabled: true, showMagnifier: true, windowSnapping: true, showHints: true,
};
export function normalizeScreenshotSettings(value: unknown): ScreenshotSettings {
  const raw = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const defaults = DEFAULT_SCREENSHOT_SETTINGS;
  const issue = raw.shortcutIssue as Record<string, unknown> | null;
  return {
    recordingEnabled: typeof raw.recordingEnabled === "boolean" ? raw.recordingEnabled : defaults.recordingEnabled,
    recordingFolder: typeof raw.recordingFolder === "string" && raw.recordingFolder.length <= 4096 ? raw.recordingFolder : null,
    recordingShortcut: typeof raw.recordingShortcut === "string" && raw.recordingShortcut.length <= 80 ? raw.recordingShortcut.trim() : "",
    recordingCopyToShelf: typeof raw.recordingCopyToShelf === "boolean" ? raw.recordingCopyToShelf : defaults.recordingCopyToShelf,
    scrollEnabled: typeof raw.scrollEnabled === "boolean" ? raw.scrollEnabled : defaults.scrollEnabled,
    actions: normalizeCaptureActions(raw.actions),
    shortcutIssue: issue && typeof issue.shortcut === "string" && typeof issue.reason === "string"
      ? { shortcut: issue.shortcut.slice(0, 80), reason: issue.reason.slice(0, 512) } : null,
    shortcut: typeof raw.shortcut === "string" && raw.shortcut.trim() && raw.shortcut.length <= 80 ? raw.shortcut.trim() : defaults.shortcut,
    shortcutEnabled: typeof raw.shortcutEnabled === "boolean" ? raw.shortcutEnabled : defaults.shortcutEnabled,
    showMagnifier: typeof raw.showMagnifier === "boolean" ? raw.showMagnifier : defaults.showMagnifier,
    windowSnapping: typeof raw.windowSnapping === "boolean" ? raw.windowSnapping : defaults.windowSnapping,
    showHints: typeof raw.showHints === "boolean" ? raw.showHints : defaults.showHints,
  };
}
export const loadScreenshotSettings = () => normalizeScreenshotSettings(readJson(SCREENSHOT_SETTINGS_KEY));
export const saveScreenshotSettings = (settings: ScreenshotSettings) => writeJson(SCREENSHOT_SETTINGS_KEY, normalizeScreenshotSettings(settings));
