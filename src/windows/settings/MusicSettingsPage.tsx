import { PluginPageGroups } from "./PluginSettingsGroup";
import { AppleMusicLyricsSection } from "../../features/media/lyrics/AppleMusicLyricsSection";
import type { IslandSettings, MusicPageStyle } from "../../features/appearance/types";
import { LyricsSettingsSection } from "../../features/media/lyrics/LyricsSettingsSection";
import { MusicSourcePrioritySection } from "../../features/media/MusicSourcePrioritySection";
import { useTranslation } from "../../i18n";
import { ModuleSwitchSection } from "./ModuleSwitchSection";
import { MediaCompatibilitySection } from "../../features/media/MediaCompatibilitySection";
import { SettingsChoice } from "../../components/settings/SettingsChoice";
import { SettingsColorRow } from "../../components/settings/SettingsColorRow";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import { MusicShortcutRows } from "../../features/media/MusicShortcutRows";
import { useMusicShortcuts } from "../../features/media/useMusicShortcuts";
import { useClipboardSettings } from "../../features/clipboard/useClipboardSettings";
import { useTranslationSettings } from "../../features/translation/useTranslationSettings";
import { useSettingsShortcutOwners } from "./useSettingsShortcutOwners";
import { findShortcutOwner } from "./shortcutConflicts";
import { requestPanelPreview } from "./storage";
import { openStandaloneSettingsWindow } from "./api";

/** Settings → Music: the module switch, which player the island follows, and where lyrics come from. */
export function MusicSettingsPage({
  settings,
  onSettingsChange,
  standalone,
}: {
  settings: IslandSettings;
  onSettingsChange: (settings: IslandSettings) => void;
  standalone: boolean;
}) {
  const t = useTranslation();
  const [shortcuts, updateShortcuts] = useMusicShortcuts();
  const [clipboard] = useClipboardSettings();
  const [translation] = useTranslationSettings();
  const owners = useSettingsShortcutOwners(settings, clipboard, translation, shortcuts);

  return (
    <>
      <ModuleSwitchSection
        label={t.settings.modules.music}
        checked={settings.musicEnabled}
        onChange={(musicEnabled) => onSettingsChange({ ...settings, musicEnabled })}
      >
        {settings.musicEnabled && (
          <>
            <SettingsToggleRow
              indent
              title={t.settings.musicSources.waveformPlayingOnly}
              checked={settings.musicWaveformPlayingOnly}
              onChange={(musicWaveformPlayingOnly) => onSettingsChange({ ...settings, musicWaveformPlayingOnly })}
            />
            <SettingsColorRow
              indent
              title={t.settings.musicSources.waveColor}
              value={settings.musicWaveColor}
              fallback={settings.taskTextColor || "#FFFFFF"}
              onChange={(musicWaveColor) => onSettingsChange({ ...settings, musicWaveColor })}
            />
            <SettingsRow
              indent
              title={t.settings.musicSources.pageStyle}
              control={
                <SettingsChoice<MusicPageStyle>
                  value={settings.musicPageStyle}
                  options={[
                    { value: "classic", label: t.settings.musicSources.pageStyles.classic },
                    { value: "vinyl", label: t.settings.musicSources.pageStyles.vinyl },
                  ]}
                  ariaLabel={t.settings.musicSources.pageStyle}
                  onChange={(musicPageStyle) => onSettingsChange({ ...settings, musicPageStyle })}
                />
              }
            />
          </>
        )}
      </ModuleSwitchSection>
      {settings.musicEnabled && <MusicSourcePrioritySection />}
      {settings.musicEnabled && <SettingsGroup title={t.settings.categories.shortcuts} footer={t.settings.shortcuts.globalHint}>
        <MusicShortcutRows shortcuts={shortcuts} onChange={updateShortcuts} takenBy={(shortcut, action) => findShortcutOwner(shortcut, owners, `music-${action}`)} />
      </SettingsGroup>}
      {settings.musicEnabled && <LyricsSettingsSection settings={settings} onSettingsChange={onSettingsChange}
        onWidthPreview={standalone ? () => requestPanelPreview("lyrics") : undefined}
        onOpenWidthSettings={standalone ? undefined : () => {
          void openStandaloneSettingsWindow("music").catch((error) => console.error("Failed to open lyric width settings", error));
        }} />}
      {settings.musicEnabled && <MediaCompatibilitySection />}
      <PluginPageGroups page="music" renderNative={() => <AppleMusicLyricsSection settings={settings} onSettingsChange={onSettingsChange} />} />
    </>
  );
}
