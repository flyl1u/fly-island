import { Fragment, type ReactNode } from "react";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { PluginIcon } from "../../features/plugins/PluginIcon";
import { PluginAudioOutputSettings } from "../../features/plugins/PluginAudioOutputSettings";
import { AUDIO_SETTING_KEYS, hasAudioOutputSettings } from "../../features/plugins/audioOutputs";
import { setPluginSetting, type InstalledPlugin } from "../../features/plugins/api";
import { visiblePluginSettings } from "../../features/plugins/pluginSettings";
import type { NativePluginId } from "../../features/plugins/native/catalog";
import { pluginsOnPage, type PlacedPlugin, type PluginPageCategory } from "../../features/plugins/placement.ts";
import { usePlugins } from "../../features/plugins/usePlugins";
import { usePlacedPlugins, usePluginName } from "../../features/plugins/usePlacedPlugins";
import { PluginManifestAction, PluginManifestSetting, PluginPermissionsRow, usePluginSettingControls } from "./PluginSettingControls";

/**
 * A packaged plugin's group on the page its settings were declared for: the settings and the
 * action buttons that belong on this page, then its version, state and permissions.
 */
export function ExternalPluginGroup({ plugin, external, page }: { plugin: PlacedPlugin; external: InstalledPlugin; page: PluginPageCategory }) {
  const { live } = usePlugins();
  const name = usePluginName()(plugin);
  const controls = usePluginSettingControls(plugin.id, name);
  const { busy, error, perform } = controls;
  const { manifest } = external;
  const home = plugin.category === page;
  // A plugin with its own island page offers its actions there.
  const actions = plugin.actionsCategory === page && !manifest.contributes.includes("panel") ? manifest.actions : [];
  const audioOutputs = home && hasAudioOutputSettings(plugin.id, manifest);
  const settings = home ? visiblePluginSettings(manifest.settings, external.settings).filter((setting) =>
    !audioOutputs || !AUDIO_SETTING_KEYS.some((key) => key === setting.key)) : [];
  // A group that would only repeat the version belongs to the plugin's main page.
  if (!home && actions.length === 0) return null;
  // A standalone page is already titled with the plugin's name.
  const titled = !plugin.standalone;
  return <SettingsGroup anchor={plugin.id}
    title={titled ? name : undefined} icon={titled ? <PluginIcon id={plugin.id} size={16} panelIcon={manifest.panel?.icon} /> : undefined}
    footer={error ? <span className="plugins-settings__error" role="alert">{error}</span> : undefined}>
    {settings.map((setting) => <PluginManifestSetting key={setting.key} plugin={external} setting={setting} controls={controls} />)}
    {audioOutputs && <PluginAudioOutputSettings plugin={external} active={external.enabled && live[plugin.id]?.status === "running"} disabled={busy}
      onSave={(key, value) => { void perform(() => setPluginSetting(plugin.id, key, value), true); }} />}
    {actions.map((action) => <PluginManifestAction key={action.id} action={action} controls={controls} />)}
    {home && <PluginPermissionsRow manifest={manifest} status={live[plugin.id]?.status} />}
  </SettingsGroup>;
}

/**
 * The groups of the plugins that declared this page, in catalog order and after the page's own
 * groups. Built-in plugins have no manifest, so the page that hosts them draws their group.
 */
export function PluginPageGroups({ page, renderNative }: {
  page: PluginPageCategory;
  renderNative?: (id: NativePluginId) => ReactNode;
}) {
  const placed = usePlacedPlugins();
  return <>{pluginsOnPage(placed, page).map((plugin) => plugin.external
    ? <ExternalPluginGroup key={plugin.id} plugin={plugin} external={plugin.external} page={page} />
    : <Fragment key={plugin.id}>{renderNative?.(plugin.native)}</Fragment>)}</>;
}
