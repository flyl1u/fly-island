import { ClockWeatherSettingsGroup } from "../../features/weather";
import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import { useCollapsedWeatherEntry } from "../../features/appearance/useCollapsedWeatherEntry";
import type { BarPageState } from "../../features/appearance/barPages";
import type { IslandSettings } from "../../features/appearance/types";
import { useTranslation } from "../../i18n";
import type { RequestPanelPreview } from "./panelPreview";

/** The standalone settings destination declared by the Clock & Weather island plugin. */
export function ClockWeatherSettingsPage({ settings, onSettingsChange, onPreview, liveBarState }: {
  settings: IslandSettings;
  onSettingsChange: (settings: IslandSettings) => void;
  onPreview: RequestPanelPreview;
  liveBarState?: BarPageState;
}) {
  const t = useTranslation().settings.plugins.clockWeather;
  const tWorldClock = useTranslation().worldClock;
  const weather = useCollapsedWeatherEntry(settings);
  const forced = !settings.weatherShowInBar && weather.available && !(liveBarState?.collapsedWeatherVisible ?? weather.visible);
  const clockForced = !settings.worldClockShowInBar && weather.worldClockAvailable
    && !(liveBarState?.collapsedClockVisible ?? weather.clockVisible);
  const recommendedWidth = weather.recommendedWidth;
  return <ClockWeatherSettingsGroup
    onPreview={() => onPreview("collapsed")}
    onWidenForSecondaryClock={recommendedWidth === null ? undefined : () => {
      onSettingsChange(settings.collapsedAutoWidth
        ? { ...settings, collapsedAutoWidthMax: recommendedWidth }
        : { ...settings, collapsedWidth: recommendedWidth });
      onPreview("collapsed");
    }}
    barRow={
      <SettingsToggleRow title={t.showInBar} checked={settings.weatherShowInBar} indent
        description={forced && <span className="settings-row__warning" role="status">{t.barRequired}</span>}
        onChange={(weatherShowInBar) => { onSettingsChange({ ...settings, weatherShowInBar }); onPreview("expanded"); }} />
    }
    clockBarRow={
      <SettingsToggleRow title={tWorldClock.showInBar} checked={settings.worldClockShowInBar}
        description={clockForced && <span className="settings-row__warning" role="status">{tWorldClock.barRequired}</span>}
        onChange={(worldClockShowInBar) => { onSettingsChange({ ...settings, worldClockShowInBar }); onPreview("expanded"); }} />
    }
  />;
}
