import type { ReactNode } from "react";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { AgentHookRows, AgentStatusDetailRow, type AgentStatusSettings } from "../../features/agent-status/AgentHookRows";
import { RelayAccountSettingsRow } from "../../features/agent-status/RelayAccountSettingsRow";
import { WorkbuddySignInRow } from "../../features/agent-status/WorkbuddySignInRow";
import { ZcodeApiKeySettingsRow } from "../../features/agent-status/ZcodeApiKeySettingsRow";
import { NATIVE_AGENTS, nativeSessionSources, useNativeAgents } from "../../features/agent-status/nativeAgents";
import { useAgentSessions } from "../../features/agent-status/useAgentSessions";
import { useWorkbuddyUsage } from "../../features/agent-status/useWorkbuddyUsage";
import type { AgentProvider, AgentTaskStatus, ExternalAgentStatus } from "../../features/agent-status/api";
import { isAgentAttentionPhase } from "../../features/agent-status/status";
import type { IslandSettings } from "../../features/appearance/types";
import { useNativePluginStates, usePlugins } from "../../features/plugins";
import { usePluginName } from "../../features/plugins/usePlacedPlugins";
import { pluginsOnPage, type PlacedPlugin } from "../../features/plugins/placement";
import { useLocale, useTranslation } from "../../i18n";
import { AgentToolCard, type ToolSection } from "./AgentToolCard";
import { AgentQuotaToolRow } from "./AgentQuotaToolRow";
import { PackagedAgentToolCard } from "./PackagedAgentToolCard";
import { BUILTIN_TOOLS, builtinToolAnchor, pluginToolAnchor, reportedToolAnchor } from "./agentToolPlacement";
import { toolBadge } from "./agentToolStatus";
import type { SettingsSearchTarget } from "./useSettingsSearch";

export function ReportedAgentRows({ reports, controller }: { reports: readonly ExternalAgentStatus[]; controller: AgentStatusSettings }) {
  return <>{reports.map((report) => <AgentStatusDetailRow key={report.id} anchor={`report:${report.id}`}
    title={report.name} status={report} statusId={report.id} controller={controller} />)}</>;
}

function reportedStatus(reports: readonly ExternalAgentStatus[]): AgentTaskStatus | undefined {
  return reports.find((report) => isAgentAttentionPhase(report.phase)) ?? reports.find((report) => report.phase === "running");
}

/** The four built-ins, then installed native and packaged AI tools sorted by their displayed name. */
export function AgentToolList({ settings, onSettingsChange, placed, controller, target, indexing, onOpenMarket }: {
  settings: IslandSettings; onSettingsChange: (next: IslandSettings) => void;
  placed: readonly PlacedPlugin[]; controller: AgentStatusSettings;
  target: SettingsSearchTarget | null; indexing: boolean; onOpenMarket: () => void;
}) {
  const t = useTranslation();
  const text = t.settings.agent;
  const { locale } = useLocale();
  const nameFor = usePluginName();
  const { enabled: nativeEnabled } = useNativePluginStates();
  const { live } = usePlugins();
  const native = useNativeAgents(settings);
  const sessions = useAgentSessions(settings.agentStatusEnabled, 5000, settings.agentSessionHours, nativeSessionSources(native));
  const workbuddy = useWorkbuddyUsage(settings.agentShowWorkbuddy, settings.agentStatusEnabled && settings.agentShowWorkbuddy && settings.agentQuotaSources.includes("workbuddy"));
  const agents = pluginsOnPage(placed, "agents");
  const reportsFor = (anchor: string) => (controller.agentStatus.others ?? []).filter((report) => reportedToolAnchor(report, agents) === anchor);
  const sessionFor = (provider: AgentProvider) => sessions.filter((session) => session.provider === provider);
  const sorted = agents.map((plugin) => ({ plugin, name: nameFor(plugin), key: pluginToolAnchor(plugin) }))
    .sort((a, b) => a.name.localeCompare(b.name, locale, { sensitivity: "base", numeric: true }) || a.key.localeCompare(b.key));
  const quota = (source: Parameters<typeof AgentQuotaToolRow>[0]["source"]) =>
    <AgentQuotaToolRow source={source} settings={settings} onSettingsChange={onSettingsChange} />;

  const nativeCard = (plugin: PlacedPlugin, name: string, key: string, reports: ExternalAgentStatus[]) => {
    const agent = NATIVE_AGENTS.find((item) => item.id === plugin.native);
    if (!agent) return null;
    const { id, setting } = agent;
    const enabled = nativeEnabled[id] && settings[setting];
    const polling = settings.agentStatusEnabled && enabled && ((id === "zcode" || id === "relay") && settings.agentQuotaSources.includes(id) || settings.agentQuotaAlertPercent > 0);
    const connection = id === "zcode" ? <div data-settings-row="api-key" data-settings-search-labels={JSON.stringify([
      text.zcodeApiKey.platform, ...Object.values(text.zcodeApiKey.platformOptions), text.zcodeApiKey.apiKey,
      text.zcodeApiKey.settings, text.zcodeApiKey.save, text.zcodeApiKey.clear, text.zcodeApiKey.cancel,
      text.zcodeApiKey.show, text.zcodeApiKey.hide,
    ])}><ZcodeApiKeySettingsRow polling={polling} /></div>
      : id === "relay" ? <div data-settings-row="accounts" data-settings-search-labels={JSON.stringify([
        text.relayAccounts.settings, text.relayAccounts.add, text.relayAccounts.edit, text.relayAccounts.delete,
        text.relayAccounts.confirmDelete, text.relayAccounts.cancel, text.relayAccounts.save,
        text.relayAccounts.name, text.relayAccounts.adapter, ...Object.values(text.relayAccounts.adapterOptions),
        text.relayAccounts.baseUrl, text.relayAccounts.accessToken, text.relayAccounts.refreshToken,
        text.relayAccounts.apiKey, text.relayAccounts.userId, text.relayAccounts.endpointPath,
        text.relayAccounts.authMode, ...Object.values(text.relayAccounts.authModes), text.relayAccounts.currency,
        text.relayAccounts.divisor, text.relayAccounts.remainingPath, text.relayAccounts.usedPath, text.relayAccounts.totalPath,
      ])}><RelayAccountSettingsRow polling={polling} /></div> : null;
    const sections: Partial<Record<ToolSection, ReactNode>> = {};
    if (connection || reports.length > 0) sections.connection = <>{connection}<ReportedAgentRows reports={reports} controller={controller} /></>;
    if (id === "kimiCode" || id === "zcode" || id === "antigravity" || id === "relay") sections.quota = quota(id);
    return <AgentToolCard key={key} toolKey={key} name={name} provider={id}
      enabled={enabled} switchDisabled={!nativeEnabled[id]}
      hint={nativeEnabled[id] ? text.sources.native[id] : text.tools.pluginDisabled}
      onToggle={(checked) => onSettingsChange({ ...settings, [setting]: checked })}
      badge={toolBadge({ sessions: sessionFor(id), status: reportedStatus(reports) })}
      sections={sections} target={target} indexing={indexing} />;
  };

  return <section className="agent-tool-list" aria-label={text.tools.title}>
    <div className="settings-group__header"><h2 className="settings-group__title">{text.tools.title}</h2></div>
    {BUILTIN_TOOLS.map(({ id, setting }) => {
      const key = builtinToolAnchor(id);
      const reports = reportsFor(key);
      const hook = id === "claudeCode" || id === "codex" ? id : null;
      const connection = hook ? <AgentHookRows provider={hook} controller={controller} />
        : id === "workbuddy" ? <div data-settings-row="login" data-settings-search-labels={JSON.stringify(Object.values(text.workbuddy))}>
          <WorkbuddySignInRow state={workbuddy.state} retry={workbuddy.retry} />
        </div> : null;
      const hint = id === "claudeCode" ? text.sources.claudeCodeHint : id === "codex" ? text.sources.codexHint
        : id === "dsh" ? text.sources.dshHint : text.sources.workbuddyHint;
      const status = hook ? controller.agentStatus[hook] : undefined;
      return <AgentToolCard key={key} toolKey={key} name={text.sources[id]} provider={id}
        enabled={settings[setting]} onToggle={(checked) => onSettingsChange({ ...settings, [setting]: checked })}
        sourceLabel={text.sources[id]} hint={hint} badge={toolBadge({
          sessions: sessionFor(id), status: reportedStatus(reports) ?? status,
          hook: hook ? controller.agentHooksState?.[hook] : undefined,
          workbuddy: id === "workbuddy" ? workbuddy.state : undefined,
        })}
        sections={{
          connection: connection || reports.length ? <>{connection}<ReportedAgentRows reports={reports} controller={controller} /></> : undefined,
          quota: quota(id),
        }} target={target} indexing={indexing} />;
    })}
    {sorted.map(({ plugin, name, key }) => {
      const reports = reportsFor(key);
      return plugin.external ? <PackagedAgentToolCard key={key} toolKey={key} name={name} external={plugin.external}
        live={live[plugin.id]} settings={settings} onSettingsChange={onSettingsChange} target={target} indexing={indexing}
        reported={reports.length ? <ReportedAgentRows reports={reports} controller={controller} /> : undefined}
        reportedStatus={reportedStatus(reports)} /> : nativeCard(plugin, name, key, reports);
    })}
    <div className="agent-tool-list__market">
      <SettingsLinkButton onClick={onOpenMarket}>{text.tools.marketplace}</SettingsLinkButton>
    </div>
  </section>;
}
