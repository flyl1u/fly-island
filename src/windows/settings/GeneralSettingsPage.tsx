import { useTranslation, type LocaleCode } from "../../i18n";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import { BehaviorSettingsSection } from "../../features/appearance/BehaviorSettingsSection";
import { ExpandRows, GameModeRow, PositionRows, TuckRows } from "../../features/appearance/IslandBehaviorRows";
import { BrowserTuckRows } from "../../features/appearance/BrowserTuckRows";
import { KeepVisibleRows } from "../../features/appearance/KeepVisibleRows";
import type { IslandSettings } from "../../features/appearance/types";
import { requestIslandPositionReset } from "./storage";
import { useLaunchAtStartup } from "./useLaunchAtStartup";
import { ConfigTransferSection } from "../../features/config-transfer/ConfigTransferSection";
import { TrayIconRow } from "./TrayIconRow";
import { ClipboardShortcutRows } from "../../features/clipboard/ClipboardShortcutRows";
import { useClipboardSettings } from "../../features/clipboard/useClipboardSettings";
import { useTranslationSettings } from "../../features/translation/useTranslationSettings";
import { useMusicShortcuts } from "../../features/media/useMusicShortcuts";
import { findShortcutOwner } from "./shortcutConflicts";
import { saveLegacySettingsUi, useLegacySettingsUi } from "./legacyUi";
import { useSettingsShortcutOwners } from "./useSettingsShortcutOwners";

/**
 * Settings → General: how the island behaves, most used first (docs/design/settings.md): startup
 * and language; opening and closing; global shortcuts; the position; tucking to the edge, with
 * when not to under auto-tuck; game mode; backup and transfer; settings window icons. How the
 * island looks, tucked included, is on appearance.
 */
export function GeneralSettingsPage({
  locale,
  settings,
  detachedSettings,
  onLocaleChange,
  onSettingsChange,
  onDetachedSettingsChange,
}: {
  locale: LocaleCode;
  settings: IslandSettings;
  detachedSettings: boolean;
  onLocaleChange: (locale: LocaleCode) => void;
  onSettingsChange: (settings: IslandSettings) => void;
  onDetachedSettingsChange: (detached: boolean) => void;
}) {
  const t = useTranslation();
  const legacyIcons = useLegacySettingsUi();
  const [launchAtStartup, updateLaunchAtStartup, launchAtStartupDisabled] = useLaunchAtStartup();
  const rows = { settings, onSettingsChange };
  const [clipboardSettings, updateClipboardSettings] = useClipboardSettings();
  const [translationSettings] = useTranslationSettings();
  const [musicShortcuts] = useMusicShortcuts();
  const owners = useSettingsShortcutOwners(settings, clipboardSettings, translationSettings, musicShortcuts);
  const takenBy = (shortcut: string) => findShortcutOwner(shortcut, owners, "clipboard");

  return (
    <>
      <BehaviorSettingsSection
        launchAtStartup={launchAtStartup}
        locale={locale}
        detachedSettings={detachedSettings}
        onDetachedSettingsChange={onDetachedSettingsChange}
        onLaunchAtStartupChange={updateLaunchAtStartup}
        launchAtStartupDisabled={launchAtStartupDisabled}
        onLocaleChange={onLocaleChange}
      >
        <TrayIconRow />
      </BehaviorSettingsSection>
      <SettingsGroup title={t.settings.expand.title}>
        <ExpandRows {...rows} />
      </SettingsGroup>
      {clipboardSettings.enabled && (
        <SettingsGroup title={t.settings.categories.shortcuts} footer={t.settings.shortcuts.globalHint}>
          <ClipboardShortcutRows
            clipboardSettings={clipboardSettings}
            onClipboardSettingsChange={updateClipboardSettings}
            takenBy={takenBy}
          />
        </SettingsGroup>
      )}
      <SettingsGroup title={t.settings.position.title} footer={settings.positionLocked ? undefined : t.settings.position.moveHint}>
        <PositionRows {...rows} onResetPosition={requestIslandPositionReset} />
      </SettingsGroup>
      <SettingsGroup
        title={t.settings.expand.tuckTitle}
        footer={settings.autoTuck
          ? <>{t.settings.keepVisible.hint}<br />{t.settings.expand.tuckLookHint}</>
          : t.settings.expand.tuckLookHint}
      >
        <TuckRows {...rows} />
        <KeepVisibleRows {...rows} />
        <BrowserTuckRows {...rows} />
      </SettingsGroup>
      <SettingsGroup title={t.settings.layout.gameTitle}>
        <GameModeRow {...rows} />
      </SettingsGroup>
      <ConfigTransferSection />
      <SettingsGroup title={t.settings.behavior.settingsWindowTitle}>
        <SettingsToggleRow
          title={t.settings.behavior.legacyIcons}
          description={t.settings.behavior.legacyIconsHint}
          checked={legacyIcons}
          onChange={saveLegacySettingsUi}
        />
      </SettingsGroup>
    </>
  );
}
