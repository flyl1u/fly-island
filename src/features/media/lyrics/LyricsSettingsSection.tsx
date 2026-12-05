import { SettingsColorRow } from "../../../components/settings/SettingsColorRow";
import { SettingsGroup } from "../../../components/settings/SettingsGroup";
import { SettingsLinkButton } from "../../../components/settings/SettingsLinkButton";
import { SettingsNumberRow } from "../../../components/settings/SettingsNumberRow";
import { SettingsRow } from "../../../components/settings/SettingsRow";
import { SettingsSliderRow } from "../../../components/settings/SettingsSliderRow";
import { SettingsToggleRow } from "../../../components/settings/SettingsToggleRow";
import { useTranslation } from "../../../i18n";
import { clamp } from "../../../utils/number";
import type { IslandSettings } from "../../appearance/types";

/**
 * Settings → Music → Lyrics: looking lyrics up online, the Chinese sources with them, and the
 * Apple Music group, which lives in its own file with the source it switches on. Timing is fixed
 * per song on the music page itself (LyricsOffsetControl).
 */
export function LyricsSettingsSection({
  settings,
  onSettingsChange,
  onWidthPreview,
  onOpenWidthSettings,
}: {
  settings: IslandSettings;
  onSettingsChange: (settings: IslandSettings) => void;
  onWidthPreview?: () => void;
  onOpenWidthSettings?: () => void;
}) {
  const t = useTranslation();
  const text = t.settings.lyrics;
  const { collapsedAutoWidthMin: min, collapsedAutoWidthMax: max } = settings;
  const width = clamp(settings.collapsedLyricsWidth ?? Math.round((min + max) / 2), min, max);
  const changeWidth = (collapsedLyricsWidth: number | null) => {
    onSettingsChange({ ...settings, collapsedLyricsWidth });
    onWidthPreview?.();
  };

  return (
    <>
      <SettingsGroup title={text.title} footer={text.hint}>
        <SettingsToggleRow
          title={text.online}
          description={text.onlineHint}
          checked={settings.lyricsOnline}
          onChange={(lyricsOnline) => onSettingsChange({ ...settings, lyricsOnline })}
        />
        {settings.lyricsOnline && (
          <SettingsToggleRow
            indent
            title={text.chinese}
            description={text.chineseHint}
            checked={settings.lyricsChinese}
            onChange={(lyricsChinese) => onSettingsChange({ ...settings, lyricsChinese })}
          />
        )}
        <SettingsToggleRow
          title={text.wordFill}
          checked={settings.lyricWordFill}
          onChange={(lyricWordFill) => onSettingsChange({ ...settings, lyricWordFill })}
        />
        <SettingsToggleRow
          title={text.marquee}
          checked={settings.lyricMarquee}
          onChange={(lyricMarquee) => onSettingsChange({ ...settings, lyricMarquee })}
        />
        {settings.collapsedAutoWidth && (onOpenWidthSettings ? (
          <SettingsRow title={text.width} description={text.widthHint}
            control={<SettingsLinkButton onClick={onOpenWidthSettings}>{text.widthOpenWindow}</SettingsLinkButton>} />
        ) : (
          <SettingsSliderRow title={text.width} description={text.widthHint}
            value={width} min={min} max={max} step={1} disabled={min === max}
            format={(value) => settings.collapsedLyricsWidth === null ? text.widthDefault : `${value} ${t.settings.appearance.collapsedDimensions.unit}`}
            onReset={settings.collapsedLyricsWidth === null ? undefined : () => changeWidth(null)}
            resetLabel={t.settings.layout.resetToDefault} onChange={changeWidth} />
        ))}
        <SettingsToggleRow
          title={text.collapsedAdditional}
          description={text.collapsedAdditionalHint}
          checked={settings.collapsedAdditionalLyrics}
          onChange={(collapsedAdditionalLyrics) => onSettingsChange({ ...settings, collapsedAdditionalLyrics })}
        />
        <SettingsColorRow
          title={text.textColor}
          value={settings.lyricTextColor}
          fallback={settings.taskTextColor || "#FFFFFF"}
          onChange={(lyricTextColor) => onSettingsChange({ ...settings, lyricTextColor })}
        />
        <SettingsColorRow
          indent
          title={text.filledColor}
          value={settings.lyricFilledColor}
          fallback={settings.lyricTextColor || settings.taskTextColor || "#FFFFFF"}
          onChange={(lyricFilledColor) => onSettingsChange({ ...settings, lyricFilledColor })}
        />
        <SettingsColorRow
          indent
          title={text.unfilledColor}
          value={settings.lyricUnfilledColor}
          fallback="#9CA3AF"
          onChange={(lyricUnfilledColor) => onSettingsChange({ ...settings, lyricUnfilledColor })}
        />
        <SettingsToggleRow
          title={text.lxEnabled}
          description={text.lxEnabledHint}
          checked={settings.lyricsLxEnabled}
          onChange={(lyricsLxEnabled) => onSettingsChange({ ...settings, lyricsLxEnabled })}
        />
        {settings.lyricsLxEnabled && <SettingsNumberRow
          indent
          title={text.lxPort}
          description={text.lxPortHint}
          value={settings.lyricsLxPort}
          min={1}
          max={65535}
          onChange={(lyricsLxPort) => onSettingsChange({ ...settings, lyricsLxPort })}
        />}
      </SettingsGroup>
    </>
  );
}
