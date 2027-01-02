import type { IslandSettings } from "../../features/appearance/types";
import { TranslationSettingsSection } from "../../features/translation/TranslationSettingsSection";
import { useTranslation } from "../../i18n";
import { ModuleSwitchSection } from "./ModuleSwitchSection";
import { TranslationShortcutRows } from "../../features/translation/TranslationShortcutRows";
import { useTranslationSettings } from "../../features/translation/useTranslationSettings";
import { useClipboardSettings } from "../../features/clipboard/useClipboardSettings";
import { findShortcutOwner } from "./shortcutConflicts";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import { hasTranslationShortcut } from "../../features/translation/storage";
import { useMusicShortcuts } from "../../features/media/useMusicShortcuts";
import { useSettingsShortcutOwners } from "./useSettingsShortcutOwners";
import type { RequestPanelPreview } from "./panelPreview";

export function TranslationSettingsPage({
  settings,
  onSettingsChange,
  onPreview,
}: {
  settings: IslandSettings;
  onSettingsChange: (settings: IslandSettings) => void;
  onPreview: RequestPanelPreview;
}) {
  const t = useTranslation();
  const [translationSettings, setTranslationSettings] = useTranslationSettings();
  const [clipboardSettings] = useClipboardSettings();
  const [musicShortcuts] = useMusicShortcuts();
  const owners = useSettingsShortcutOwners(settings, clipboardSettings, translationSettings, musicShortcuts);
  const takenBy = (shortcut: string) => findShortcutOwner(shortcut, owners, "translation");
  const text = t.settings.translation;
  const forced = !settings.translationShowInBar && !hasTranslationShortcut(translationSettings);

  return (
    <>
      <ModuleSwitchSection
        label={t.settings.modules.translation}
        checked={settings.translationEnabled}
        onChange={(translationEnabled) => onSettingsChange({ ...settings, translationEnabled })}
      />
      {settings.translationEnabled && <TranslationSettingsSection />}
      {settings.translationEnabled && (
        <SettingsGroup title={t.settings.translation.serviceTitle}>
          <SettingsToggleRow
            title={t.settings.translation.pasteOnOpen}
            description={t.settings.translation.pasteOnOpenHint}
            checked={translationSettings.pasteClipboardOnOpen}
            onChange={(pasteClipboardOnOpen) => setTranslationSettings((current) => ({ ...current, pasteClipboardOnOpen }))}
          />
        </SettingsGroup>
      )}
      {settings.translationEnabled && (
        <SettingsGroup title={t.settings.categories.shortcuts} footer={t.settings.shortcuts.globalHint}>
          <TranslationShortcutRows settings={translationSettings} onSettingsChange={setTranslationSettings} takenBy={takenBy}
            onShortcutChanged={settings.translationShowInBar ? undefined : () => onPreview("expanded")} />
          <SettingsToggleRow title={text.showInBar} checked={settings.translationShowInBar}
            description={<>
              {translationSettings.shortcut.trim() && text.showInBarDescription(translationSettings.shortcut)}
              {forced && <span className="settings-row__warning" role="status">{text.barRequired}</span>}
            </>}
            onChange={(translationShowInBar) => onSettingsChange({ ...settings, translationShowInBar })} />
        </SettingsGroup>
      )}
    </>
  );
}
