import type { IslandSettings } from "../../features/appearance/types";
import type { ClipboardHistorySettings } from "../../features/clipboard/api";
import { APPROVAL_HOTKEYS } from "../../features/agent-status/approvals/api";
import { MUSIC_SHORTCUT_ACTIONS, type MusicShortcuts } from "../../features/media/shortcuts";
import type { TranslationSettings } from "../../features/translation/storage";
import { useLocale, useTranslation } from "../../i18n";
import { recordingText } from "../../i18n/sections/settings/recording";
import { collectShortcutOwners } from "./shortcutConflicts";
import { useNativePlugins } from "../../features/plugins/native";
import { useWindowTopmostPreferences } from "../../features/window-topmost/preferences";
import { useScreenshotSettings } from "../../features/screenshot/useScreenshotSettings";

/** Each shortcut page supplies the live settings it already uses; labels stay in this window layer. */
export function useSettingsShortcutOwners(settings: IslandSettings, clipboard: ClipboardHistorySettings, translation: TranslationSettings, music: MusicShortcuts) {
  const t = useTranslation();
  const { locale } = useLocale();
  const screenshot = useScreenshotSettings();
  const nativePlugins = useNativePlugins();
  const screenshotEnabled = nativePlugins.screenshot;
  const topmost = useWindowTopmostPreferences();
  const owners = collectShortcutOwners({
    clipboard: { id: "clipboard", label: t.settings.clipboard.shortcut, shortcut: clipboard.shortcut, enabled: clipboard.enabled && clipboard.shortcutEnabled },
    translation: { id: "translation", label: t.settings.shortcuts.openTranslation, shortcut: translation.shortcut, enabled: settings.translationEnabled && translation.shortcutEnabled },
    music: settings.musicEnabled ? MUSIC_SHORTCUT_ACTIONS.map((action) => ({ id: `music-${action}`, label: t.settings.shortcuts.music[action], shortcut: music[action] })) : [],
    // Approval keys must stay free for a future permission card, even when approval is currently off.
    approvals: APPROVAL_HOTKEYS.map((hotkey) => ({ id: `approval-${hotkey.action}`, label: t.settings.shortcuts.approval, shortcut: hotkey.shortcut })),
  });
  if (screenshotEnabled && screenshot.shortcutEnabled) owners.push({ id: "screenshot", label: t.screenshot.plugin.shortcut, shortcut: screenshot.shortcut });
  if (screenshotEnabled && screenshot.recordingEnabled && screenshot.recordingShortcut) {
    owners.push({ id: "screenshot-recording", label: recordingText(locale).shortcut, shortcut: screenshot.recordingShortcut });
  }
  if (nativePlugins["window-topmost"] && topmost.shortcut) owners.push({ id: "window-topmost", label: t.settings.plugins.market.items["window-topmost"].name, shortcut: topmost.shortcut });
  return owners;
}
