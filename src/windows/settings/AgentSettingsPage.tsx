import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { AgentAlertSettings } from "../../features/agent-status/AgentAlertSettings";
import { AgentReplyMarkerSettings } from "../../features/agent-status/AgentReplyMarkerSettings";
import { useAgentStatusSettings } from "../../features/agent-status/useAgentStatusSettings";
import { AGENT_PROVIDER_LABELS, getAgentHooksNotice, getAgentStatusLabel } from "../../features/agent-status/status";
import type { IslandSettings } from "../../features/appearance/types";
import type { PlacedPlugin } from "../../features/plugins/placement";
import { useTranslation } from "../../i18n";
import { AgentSessionListSettings } from "./AgentSessionListSettings";
import { AgentToolList, ReportedAgentRows } from "./AgentToolList";
import { builtinToolAnchor, hookRepairTarget, reportedToolAnchor } from "./agentToolPlacement";
import type { SettingsSearchTarget } from "./useSettingsSearch";

/** Shared preferences first, then one card for every built-in or installed AI tool. */
export function AgentSettingsPage({ settings, onSettingsChange, placed, target, onReveal, onOpenMarket, indexing = false }: {
  settings: IslandSettings;
  onSettingsChange: (settings: IslandSettings) => void;
  placed: readonly PlacedPlugin[];
  target: SettingsSearchTarget | null;
  onReveal: (target: SettingsSearchTarget) => void;
  onOpenMarket: () => void;
  indexing?: boolean;
}) {
  const t = useTranslation();
  const text = t.settings.agent;
  const controller = useAgentStatusSettings();
  const hooks = controller.agentHooksState;
  const notice = getAgentHooksNotice(hooks);
  const unknownReports = (controller.agentStatus.others ?? []).filter((report) => reportedToolAnchor(report, placed) === null);
  const hookSummary = (["claudeCode", "codex"] as const).map((provider) =>
    `${AGENT_PROVIDER_LABELS[provider]}: ${hooks ? text.tools.hookState[hooks[provider]] : text.tools.hookUnknown}`).join(" · ");

  return <>
    <SettingsGroup title={text.tools.display} searchAnchor="ai:display">
      <div data-settings-row="master" data-settings-search-labels={JSON.stringify([text.title, text.currentStatus, ...Object.values(text.tools.hookState), text.hooksMissing, text.hooksOutdated])}>
        <SettingsToggleRow title={t.settings.modules.agents} checked={settings.agentStatusEnabled}
          onChange={(agentStatusEnabled) => onSettingsChange({ ...settings, agentStatusEnabled })}
          description={<span className="agent-tools__hooks-summary">
            <span>{t.settings.modules.hint}</span>
            <span>{text.currentStatus}: {getAgentStatusLabel(controller.agentStatus, t)}</span>
            <span>{hookSummary}{" "}
            {notice &&
              <SettingsLinkButton onClick={() => onReveal({ category: "agents", kind: "row", title: text.tools.hooks,
                anchor: builtinToolAnchor(hookRepairTarget(settings, hooks)), rowAnchor: "hooks" })}>{text.install}</SettingsLinkButton>}
            </span>
          </span>} />
      </div>
      <div data-settings-row="session-title" data-settings-search-labels={JSON.stringify([text.sessionTitleSection])}>
        <SettingsToggleRow title={text.sessionTitle} description={text.sessionTitleHint} checked={settings.agentTitleEnabled}
          onChange={(agentTitleEnabled) => onSettingsChange({ ...settings, agentTitleEnabled })} />
      </div>
      <AgentSessionListSettings settings={settings} onSettingsChange={onSettingsChange} />
      <ReportedAgentRows reports={unknownReports} controller={controller} />
    </SettingsGroup>
    <SettingsGroup title={text.tools.alertsApproval} searchAnchor="ai:alerts">
      <AgentAlertSettings settings={settings} onSettingsChange={onSettingsChange} />
      <AgentReplyMarkerSettings indexing={indexing} />
    </SettingsGroup>
    <AgentToolList settings={settings} onSettingsChange={onSettingsChange} placed={placed} controller={controller}
      target={target} indexing={indexing} onOpenMarket={onOpenMarket} />
  </>;
}
