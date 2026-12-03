import { CenteredClockSettingsGroup } from "../../features/centered-clock";
import type { RequestPanelPreview } from "./panelPreview";

/** The standalone settings destination declared by the Centered Clock island plugin. */
export function CenteredClockSettingsPage({ onPreview }: { onPreview: RequestPanelPreview }) {
  return <CenteredClockSettingsGroup onPreview={() => onPreview("centeredClock")} />;
}
