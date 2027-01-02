import { readJson, writeJson } from "../../lib/storage.ts";
import {
  DEFAULT_TRANSLATION_PROVIDER,
  LEGACY_TRANSLATION_PROVIDER,
  isTranslationProvider,
  type TranslationProvider,
} from "./providers.ts";
import { isDirection, type Direction } from "./directions.ts";

export type { Direction } from "./directions.ts";
export type TranslationSettings = {
  shortcut: string;
  /** Off releases the global shortcut while translation itself stays on. */
  shortcutEnabled: boolean;
  direction: Direction;
  provider: TranslationProvider;
  /** Base URL of the OpenAI-compatible service used by the "custom" provider. */
  customBaseUrl: string;
  /** Model per provider; an empty or missing entry uses the provider's default. */
  models: Partial<Record<TranslationProvider, string>>;
  /** Fill an empty source from the clipboard when the translation window opens. */
  pasteClipboardOnOpen: boolean;
  /** Translate after the source has stopped changing, while the window is open. */
  autoTranslate: boolean;
};
export const STORAGE_KEY = "fly-island-translation-settings";
const LEGACY_DEFAULT_SHORTCUTS = new Set(["Alt+Space", "Alt+C"]);

export const DEFAULT_SETTINGS: TranslationSettings = {
  shortcut: "Ctrl+Shift+F",
  shortcutEnabled: true,
  direction: "auto",
  provider: DEFAULT_TRANSLATION_PROVIDER,
  customBaseUrl: "",
  models: {},
  pasteClipboardOnOpen: true,
  autoTranslate: false,
};

export function hasTranslationShortcut(settings: Pick<TranslationSettings, "shortcut" | "shortcutEnabled">): boolean {
  return settings.shortcutEnabled && settings.shortcut.trim().length > 0;
}

function normalizeModels(value: unknown): TranslationSettings["models"] {
  if (typeof value !== "object" || value === null) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [TranslationProvider, string] =>
        isTranslationProvider(entry[0]) && typeof entry[1] === "string",
    ),
  );
}

export function normalizeTranslationSettings(stored: unknown): TranslationSettings {
  if (typeof stored !== "object" || stored === null) return DEFAULT_SETTINGS;
  const value = stored as Record<string, unknown>;
  const shortcut = typeof value.shortcut === "string" ? value.shortcut : DEFAULT_SETTINGS.shortcut;
  return {
    // Earlier defaults move to the current one; a shortcut the user picked is kept.
    shortcut: LEGACY_DEFAULT_SHORTCUTS.has(shortcut) ? DEFAULT_SETTINGS.shortcut : shortcut,
    // Saved before the switch existed: the shortcut was always on.
    shortcutEnabled: value.shortcutEnabled !== false,
    direction: isDirection(value.direction) ? value.direction : "auto",
    provider: isTranslationProvider(value.provider) ? value.provider : LEGACY_TRANSLATION_PROVIDER,
    customBaseUrl: typeof value.customBaseUrl === "string" ? value.customBaseUrl : "",
    models: normalizeModels(value.models),
    // A switch again. Opening the window always pasted before it existed, so old settings
    // keep that default on unless the user explicitly saved it off.
    pasteClipboardOnOpen: value.pasteClipboardOnOpen !== false,
    // No longer a setting: translating as you type keeps its default of off.
    autoTranslate: DEFAULT_SETTINGS.autoTranslate,
  };
}

export function loadSettings(): TranslationSettings {
  return normalizeTranslationSettings(readJson(STORAGE_KEY));
}

export function saveTranslationSettings(settings: TranslationSettings): boolean {
  return writeJson(STORAGE_KEY, settings);
}
