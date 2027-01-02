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
export const RECORDING_AUDIOS = ["silent", "system", "microphone", "both"] as const;
export const RECORDING_CODECS = ["h264", "h265"] as const;
export const RECORDING_FPS = [15, 30, 60] as const;
export const RECORDING_QUALITIES = ["original", "high", "standard"] as const;
export const RECORDING_DELAYS = [0, 3] as const;
export const RECORDING_MAX_MINUTES = [15, 30, 60, 120] as const;
export const RECORDING_GIF_WIDTHS = [320, 480, 640, 960] as const;
export const RECORDING_GIF_FPS = [6, 10, 15] as const;

export type RecordingPreferences = {
  audio: (typeof RECORDING_AUDIOS)[number];
  microphoneId: string | null;
  codec: (typeof RECORDING_CODECS)[number];
  fps: (typeof RECORDING_FPS)[number];
  quality: (typeof RECORDING_QUALITIES)[number];
  delay: (typeof RECORDING_DELAYS)[number];
  maxMinutes: (typeof RECORDING_MAX_MINUTES)[number] | null;
  cursor: boolean;
  highlight: boolean;
  hideIsland: boolean;
  gifWidth: (typeof RECORDING_GIF_WIDTHS)[number];
  gifFps: (typeof RECORDING_GIF_FPS)[number];
};

export const DEFAULT_RECORDING_PREFERENCES: RecordingPreferences = {
  audio: "silent",
  microphoneId: null,
  codec: "h264",
  fps: 30,
  quality: "original",
  delay: 0,
  maxMinutes: null,
  cursor: true,
  highlight: false,
  hideIsland: false,
  gifWidth: 480,
  gifFps: 10,
};

function pickOption<T>(allowed: readonly T[], value: unknown, fallback: T): T {
  return (allowed as readonly unknown[]).includes(value) ? (value as T) : fallback;
}

export function normalizeRecordingPreferences(value: unknown): RecordingPreferences {
  const raw = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const defaults = DEFAULT_RECORDING_PREFERENCES;
  const microphoneId = typeof raw.microphoneId === "string" && raw.microphoneId.trim() && raw.microphoneId.length <= 512
    ? raw.microphoneId : null;
  return {
    audio: pickOption(RECORDING_AUDIOS, raw.audio, defaults.audio),
    microphoneId,
    codec: pickOption(RECORDING_CODECS, raw.codec, defaults.codec),
    fps: pickOption(RECORDING_FPS, raw.fps, defaults.fps),
    quality: pickOption(RECORDING_QUALITIES, raw.quality, defaults.quality),
    delay: pickOption(RECORDING_DELAYS, raw.delay, defaults.delay),
    maxMinutes: (RECORDING_MAX_MINUTES as readonly unknown[]).includes(raw.maxMinutes)
      ? raw.maxMinutes as RecordingPreferences["maxMinutes"] : null,
    cursor: typeof raw.cursor === "boolean" ? raw.cursor : defaults.cursor,
    highlight: typeof raw.highlight === "boolean" ? raw.highlight : defaults.highlight,
    hideIsland: typeof raw.hideIsland === "boolean" ? raw.hideIsland : defaults.hideIsland,
    gifWidth: pickOption(RECORDING_GIF_WIDTHS, raw.gifWidth, defaults.gifWidth),
    gifFps: pickOption(RECORDING_GIF_FPS, raw.gifFps, defaults.gifFps),
  };
}

export const WATERMARK_TYPES = ["time", "text", "image"] as const;
export type WatermarkType = (typeof WATERMARK_TYPES)[number];
export const WATERMARK_MODES = ["corner", "tile"] as const;
export type WatermarkMode = (typeof WATERMARK_MODES)[number];
export const SCREENSHOT_SETTINGS_KEY = "fly-island-screenshot-settings";
export type ScreenshotSettings = {
  shortcutIssue: { shortcut: string; reason: string } | null;
  scrollEnabled: boolean;
  recordingEnabled: boolean;
  recordingShortcut: string;
  recordingFolder: string | null;
  recordingCopyToShelf: boolean;
  watermarkEnabled: boolean;
  watermarkType: WatermarkType;
  watermarkMode: WatermarkMode;
  watermarkText: string;
  watermarkImagePath: string | null;
  recordingPreferences: RecordingPreferences;
  actions: typeof DEFAULT_CAPTURE_ACTIONS;
  shortcut: string; shortcutEnabled: boolean; showMagnifier: boolean; windowSnapping: boolean; showHints: boolean;
};
export const DEFAULT_SCREENSHOT_SETTINGS: ScreenshotSettings = {
  scrollEnabled: true,
  recordingEnabled: true,
  recordingShortcut: "",
  recordingFolder: null,
  recordingCopyToShelf: true,
  watermarkEnabled: false,
  watermarkType: "time",
  watermarkMode: "corner",
  watermarkText: "Fly Island",
  watermarkImagePath: null,
  recordingPreferences: { ...DEFAULT_RECORDING_PREFERENCES },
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
    watermarkEnabled: typeof raw.watermarkEnabled === "boolean" ? raw.watermarkEnabled : defaults.watermarkEnabled,
    watermarkType: pickOption(WATERMARK_TYPES, raw.watermarkType, defaults.watermarkType),
    watermarkMode: pickOption(WATERMARK_MODES, raw.watermarkMode, defaults.watermarkMode),
    watermarkText: typeof raw.watermarkText === "string" && raw.watermarkText.trim()
      ? raw.watermarkText.trim().slice(0, 80) : defaults.watermarkText,
    watermarkImagePath: typeof raw.watermarkImagePath === "string" && raw.watermarkImagePath.trim() && raw.watermarkImagePath.length <= 4096
      ? raw.watermarkImagePath : null,
    recordingPreferences: normalizeRecordingPreferences(raw.recordingPreferences),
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
