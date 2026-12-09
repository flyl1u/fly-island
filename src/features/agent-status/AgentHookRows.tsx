import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { useTranslation } from "../../i18n";
import type { AgentTaskStatus, HookAgentProvider } from "./api";
import { getAgentHooksNotice, getAgentPhaseLabel, isAgentAttentionPhase } from "./status";
import type { useAgentStatusSettings } from "./useAgentStatusSettings";
import "./AgentHookRows.css";

export type AgentStatusSettings = ReturnType<typeof useAgentStatusSettings>;

/** Both cards present the same install/repair operation and its shared result. */
export function AgentHookRows({ provider, controller }: { provider: HookAgentProvider; controller: AgentStatusSettings }) {
  const text = useTranslation().settings.agent;
  const { agentHooksState: hooks, agentHooksInstallState: install, agentHooksInstallResult: result,
    agentHooksInstallError: error, onInstallAgentHooks, agentStatus } = controller;
  const hookState = hooks?.[provider];
  const notice = getAgentHooksNotice(hooks);
  const warning = notice === "update" || hookState === "outdated" ? text.hooksOutdated
    : hookState === "notInstalled" ? text.hooksMissing : null;
  const installLabel = install === "installing" ? text.installing : install === "installed" ? text.installed : text.install;
  return <>
    <div data-settings-row="hooks" data-settings-search-labels={JSON.stringify([text.install, text.installing, text.installed, text.scriptsDir, text.hooksOutdated, text.hooksMissing])}>
      <SettingsRow title={text.tools.hooks} control={
        <SettingsLinkButton disabled={install === "installing"} onClick={onInstallAgentHooks}>{installLabel}</SettingsLinkButton>
      } description={<>
        {text.tools.hooksHint} {hookState ? text.tools.hookState[hookState] : text.tools.hookUnknown}
        {warning && <><br /><span className="agent-hooks-message agent-hooks-message--attention" role="status"><CircleAlert size={13} aria-hidden="true" />{warning}</span></>}
        {install === "error" && <><br /><span className="agent-hooks-message agent-hooks-message--error" role="alert">{error}</span></>}
        {install === "installed" && result && <><br /><span className="agent-hooks-message">{text.scriptsDir} <code>{result.scriptsDir}</code></span></>}
      </>} />
    </div>
    <AgentStatusDetailRow anchor="status" title={text.currentStatus} status={agentStatus[provider]} statusId={provider} controller={controller} />
  </>;
}

/** Reported sources keep their original clear command and exact phase, not just a header badge. */
export function AgentStatusDetailRow({ anchor, title, status, statusId, controller }: {
  anchor: string; title: ReactNode; status: AgentTaskStatus; statusId: string; controller: AgentStatusSettings;
}) {
  const t = useTranslation();
  const text = t.settings.agent;
  const attention = isAgentAttentionPhase(status.phase);
  const clearing = controller.clearingAgentProvider === statusId;
  return <div data-settings-row={anchor} data-settings-search-labels={JSON.stringify([text.clearStatus, ...Object.values(t.agent.phase)])}>
    <SettingsRow title={title} control={<>
      <span className={attention ? "agent-hooks-value agent-hooks-value--attention" : "agent-hooks-value"}>
        {getAgentPhaseLabel(status.phase, t)}
      </span>
      {attention && <SettingsLinkButton disabled={clearing} onClick={() => controller.onClearAgentStatus(statusId)}>
        {clearing ? text.clearing : text.clearStatus}
      </SettingsLinkButton>}
    </>} />
  </div>;
}
