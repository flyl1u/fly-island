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
  const weather = useCollapsedWeatherEntry(settings, !liveBarState);
  const forced = !settings.weatherShowInBar && weather.available && !(liveBarState?.collapsedWeatherVisible ?? weather.visible);
  return <ClockWeatherSettingsGroup onPreview={() => onPreview("collapsed")} barRow={
    <SettingsToggleRow title={t.showInBar} checked={settings.weatherShowInBar} indent
      description={forced && <span className="settings-row__warning" role="status">{t.barRequired}</span>}
      onChange={(weatherShowInBar) => { onSettingsChange({ ...settings, weatherShowInBar }); onPreview("expanded"); }} />
  } />;
}
