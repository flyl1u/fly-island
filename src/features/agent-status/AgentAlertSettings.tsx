import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import { useTranslation } from "../../i18n";
import type { IslandSettings } from "../appearance/types";
import { useAgentApprovalSettings } from "./approvals/useAgentApprovalSettings";
import { useAgentSoundSettings } from "./sounds/useAgentSoundSettings";

/**
 * AI Tools → Alerts and approvals: when the Agent page pops up, approving on the island,
 * and sounds, one switch each. How long a pop-up stays, reminders, quota alerts, the sound pack,
 * volume, events and quiet hours keep their defaults.
 */
export function AgentAlertSettings({
  settings,
  onSettingsChange,
}: {
  settings: IslandSettings;
  onSettingsChange: (settings: IslandSettings) => void;
}) {
  const t = useTranslation();
  const text = t.settings.agent;
  const update = (patch: Partial<IslandSettings>) => onSettingsChange({ ...settings, ...patch });
  const [approval, setApproval] = useAgentApprovalSettings();
  const [sounds, setSounds] = useAgentSoundSettings();

  return (
    <>
      <div data-settings-row="alert-waiting" data-settings-search-labels={JSON.stringify([text.alerts.title])}>
        <SettingsToggleRow title={text.alerts.waiting} checked={settings.agentAlertWaiting} onChange={(agentAlertWaiting) => update({ agentAlertWaiting })} />
      </div>
      <div data-settings-row="alert-completed" data-settings-search-labels={JSON.stringify([text.alerts.title])}>
        <SettingsToggleRow title={text.alerts.completed} description={text.alerts.hint} checked={settings.agentAlertCompleted} onChange={(agentAlertCompleted) => update({ agentAlertCompleted })} />
      </div>
      <SettingsToggleRow
          title={t.settings.sounds.enabled}
          description={t.settings.sounds.enabledHint}
          checked={sounds.enabled}
          onChange={(enabled) => setSounds((current) => ({ ...current, enabled }))}
      />
      <div data-settings-row="approval" data-settings-search-labels={JSON.stringify([text.approval.title])}>
        <SettingsToggleRow title={text.approval.onIsland} description={text.approval.hint} checked={approval.onIsland} onChange={(onIsland) => setApproval({ ...approval, onIsland })} />
      </div>
    </>
  );
}
