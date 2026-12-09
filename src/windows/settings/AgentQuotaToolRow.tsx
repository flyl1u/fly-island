import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import { quotaSourceSelected, withQuotaSource, type SelectableQuotaSource } from "../../features/agent-status/quotaSelection";
import type { IslandSettings } from "../../features/appearance/types";
import { useTranslation } from "../../i18n";

export function AgentQuotaToolRow({ source, settings, onSettingsChange }: {
  source: SelectableQuotaSource; settings: IslandSettings; onSettingsChange: (next: IslandSettings) => void;
}) {
  const text = useTranslation().settings.agent;
  return <div data-settings-row="quota" data-settings-search-labels={JSON.stringify([text.quotaRings.title, text.quotaRings.hint, source === "minimax" ? "MiniMax" : text.quotaRings.sources[source]])}>
    <SettingsToggleRow title={text.tools.quotaToggle} checked={quotaSourceSelected(settings, source)}
      onChange={(checked) => onSettingsChange(withQuotaSource(settings, source, checked))} />
  </div>;
}
