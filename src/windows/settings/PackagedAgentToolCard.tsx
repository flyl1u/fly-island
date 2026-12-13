import type { ReactNode } from "react";
import type { InstalledPlugin, PluginsSnapshot } from "../../features/plugins/api";
import { setPluginEnabled } from "../../features/plugins/api";
import { visiblePluginSettings } from "../../features/plugins/pluginSettings";
import type { IslandSettings } from "../../features/appearance/types";
import type { AgentTaskStatus } from "../../features/agent-status/api";
import { useLocale, useTranslation } from "../../i18n";
import { AgentQuotaToolRow } from "./AgentQuotaToolRow";
import { AgentToolCard, type ToolSection } from "./AgentToolCard";
import { pluginSettingSection, sourceManifestSetting } from "./agentToolPlacement";
import { toolBadge } from "./agentToolStatus";
import { PluginManifestAction, PluginManifestSetting, PluginPermissionsRow, usePluginSettingControls } from "./PluginSettingControls";
import type { SettingsSearchTarget } from "./useSettingsSearch";

export function PackagedAgentToolCard({ external, toolKey, name, live, settings, onSettingsChange,
  target, indexing, reported, reportedStatus }: {
  external: InstalledPlugin; toolKey: string; name: string; live?: PluginsSnapshot["live"][string];
  settings: IslandSettings; onSettingsChange: (next: IslandSettings) => void;
  target: SettingsSearchTarget | null; indexing: boolean; reported?: ReactNode; reportedStatus?: AgentTaskStatus;
}) {
  const t = useTranslation();
  const { locale } = useLocale();
  const pluginLocale = locale === "zh-CN" ? "zh-CN" : "en";
  const { manifest, enabled: runtimeEnabled } = external;
  const id = manifest.id;
  const controls = usePluginSettingControls(id, name);
  const source = sourceManifestSetting(id, manifest.settings);
  // Doubao already has a source toggle; other v1 packages only have the market runtime switch.
  const enabled = runtimeEnabled && (!source || (external.settings[source.key] ?? source.default) === true);
  const fields = indexing ? manifest.settings : visiblePluginSettings(manifest.settings, external.settings);
  const sections: Record<ToolSection, ReactNode[]> = { connection: [], sessions: [], quota: [], reminders: [] };

  for (const field of fields) {
    const section = pluginSettingSection(id, field.key);
    if (section === "source" && field.key === source?.key) continue;
    sections[section === "source" ? "connection" : section].push(
      <div key={field.key} data-settings-row={`setting:${field.key}`}
        data-settings-search-labels={JSON.stringify((field.options ?? []).map((option) => option.label[pluginLocale]))}>
        <PluginManifestSetting plugin={external} setting={field} controls={controls} />
      </div>,
    );
  }
  if (!manifest.contributes.includes("panel")) {
    for (const action of manifest.actions) sections.connection.push(<div key={`action:${action.id}`} data-settings-row={`action:${action.id}`}>
      <PluginManifestAction action={action} controls={controls} />
    </div>);
  }
  if (reported) sections.connection.push(reported);
  if (id === "minimax") sections.quota.push(<AgentQuotaToolRow key="quota" source="minimax" settings={settings} onSettingsChange={onSettingsChange} />);

  return <AgentToolCard toolKey={toolKey} name={name} provider="plugin" pluginId={id}
    enabled={enabled} switchDisabled={controls.busy || Boolean(source && !runtimeEnabled)}
    onToggle={(checked) => {
      if (source) controls.save(source, checked);
      else void controls.perform(() => setPluginEnabled(id, checked), true);
    }}
    sourceLabel={source?.label[pluginLocale] ?? t.settings.plugins.enabled}
    hint={source && !runtimeEnabled ? t.settings.agent.tools.pluginDisabled : source?.description?.[pluginLocale] ?? manifest.description[pluginLocale]}
    badge={toolBadge({ live, status: reportedStatus })}
    sections={Object.fromEntries(Object.entries(sections).filter(([, rows]) => rows.length > 0))}
    permissions={<div data-settings-row="permissions" data-settings-search-labels={JSON.stringify(manifest.permissions.map((permission) => t.settings.plugins.permission[permission] ?? permission))}>
      <PluginPermissionsRow manifest={manifest} status={live?.status} />
    </div>}
    error={controls.error} target={target} indexing={indexing} />;
}
