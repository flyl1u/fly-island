import { OffWorkCountdownSettingsGroup } from "../../features/off-work-countdown";
import type { RequestPanelPreview } from "./panelPreview";

/** The standalone settings destination declared by the off-work countdown plugin. */
export function OffWorkCountdownSettingsPage({ onPreview }: { onPreview: RequestPanelPreview }) {
  return <OffWorkCountdownSettingsGroup onPreview={onPreview} />;
}
