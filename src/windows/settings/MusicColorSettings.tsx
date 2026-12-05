import { SettingsColorRow } from "../../components/settings/SettingsColorRow";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { resolveSchemeColors } from "../../features/appearance/theme";
import type { IslandSettings } from "../../features/appearance/types";
import { useResolvedScheme } from "../../features/appearance/useDocumentTheme";
import { useTranslation } from "../../i18n";
import { rgbChannels } from "../../utils/color";
import "./MusicColorSettings.css";

function blendOnIsland(ink: string, fill: string, opacity: number) {
  const background = rgbChannels(fill);
  const parts = rgbChannels(ink).map((channel, index) =>
    Math.round(opacity * channel + (1 - opacity) * background[index]).toString(16).padStart(2, "0"));
  return `#${parts.join("")}`;
}

/** Shows the theme colours as they appear on the collapsed-island preview. */
export function MusicColorSettings({ settings, onSettingsChange }: {
  settings: IslandSettings;
  onSettingsChange: (settings: IslandSettings) => void;
}) {
  const t = useTranslation();
  const scheme = useResolvedScheme(settings.colorScheme);
  const { tone, islandBackgroundColor, taskTextColor } = resolveSchemeColors(settings, scheme);
  const lyricInk = settings.lyricTextColor || taskTextColor;
  const wave = tone === "light" ? { ink: "#1A1A20", opacity: 0.72 } : { ink: "#F8F6F0", opacity: 0.68 };
  const rows = [
    ["lyricTextColor", t.settings.lyrics.textColor, taskTextColor],
    ["lyricFilledColor", t.settings.lyrics.filledColor, lyricInk],
    ["lyricUnfilledColor", t.settings.lyrics.unfilledColor, blendOnIsland(lyricInk, islandBackgroundColor, 0.55)],
    ["musicWaveColor", t.settings.musicSources.waveColor, blendOnIsland(wave.ink, islandBackgroundColor, wave.opacity)],
  ] as const;

  return (
    <SettingsGroup title={t.settings.colors.title}>
      <div className="music-color-grid">
        {rows.map(([key, title, fallback]) => (
          <SettingsColorRow key={key} title={title} value={settings[key]} fallback={fallback}
            onChange={(color) => onSettingsChange({ ...settings, [key]: color })} />
        ))}
      </div>
    </SettingsGroup>
  );
}
