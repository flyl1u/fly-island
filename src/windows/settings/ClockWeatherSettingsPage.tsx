import { ClockWeatherSettingsGroup } from "../../features/weather";
import type { RequestPanelPreview } from "./panelPreview";

/** The standalone settings destination declared by the Clock & Weather island plugin. */
export function ClockWeatherSettingsPage({ onPreview }: { onPreview: RequestPanelPreview }) {
  return <ClockWeatherSettingsGroup onPreview={() => onPreview("collapsed")} />;
}
