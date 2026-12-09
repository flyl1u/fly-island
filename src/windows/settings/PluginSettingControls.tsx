import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { PluginSettingRow } from "../../features/plugins/PluginSettingRow";
import { runPluginAction, setPluginSetting, type InstalledPlugin, type PluginManifest, type PluginSetting } from "../../features/plugins/api";
import { pluginFailureCode } from "../../features/plugins/errors";
import { refreshPlugins } from "../../features/plugins/usePlugins";
import { useLocale, useTranslation } from "../../i18n";
import "./PluginSettingsGroup.css";

/** All settings surfaces use the same host calls, busy state, refresh and failure messages. */
export function usePluginSettingControls(id: string, name: string) {
  const text = useTranslation().settings.plugins;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const perform = async (action: () => Promise<unknown>, block: boolean) => {
    if (block) setBusy(true);
    setError("");
    try { await action(); await refreshPlugins(); }
    catch (failure) {
      const code = pluginFailureCode(failure);
      setError(code ? text.market.failure[code] : text.market.operationFailed(name));
    } finally { if (block) setBusy(false); }
  };
  return {
    busy, error, perform,
    save: (setting: PluginSetting, value: boolean | string) => void perform(() => setPluginSetting(id, setting.key, value), setting.type !== "number"),
    run: (action: string) => void perform(() => runPluginAction(id, action), true),
  };
}

export type PluginSettingControls = ReturnType<typeof usePluginSettingControls>;

export function PluginManifestSetting({ plugin, setting, controls }: {
  plugin: InstalledPlugin; setting: PluginSetting; controls: PluginSettingControls;
}) {
  return <PluginSettingRow
    key={`${plugin.manifest.id}/${setting.key}/${setting.type === "number" ? "number" : JSON.stringify(plugin.settings[setting.key])}`}
    setting={setting} value={plugin.settings[setting.key] ?? setting.default} disabled={controls.busy}
    onSave={(value) => controls.save(setting, value)} />;
}

export function PluginManifestAction({ action, controls }: {
  action: PluginManifest["actions"][number]; controls: PluginSettingControls;
}) {
  const text = useTranslation().settings.plugins;
  const { locale } = useLocale();
  const label = action.label[locale === "zh-CN" ? "zh-CN" : "en"];
  return <SettingsRow title={label} control={
    <SettingsLinkButton disabled={controls.busy} ariaLabel={label}
      onClick={() => controls.run(action.id)}>{text.runAction}</SettingsLinkButton>} />;
}

export function PluginPermissionsRow({ manifest, status }: { manifest: PluginManifest; status?: string }) {
  const t = useTranslation().settings.plugins;
  return <SettingsRow description={`${manifest.version} · ${t.status[status ?? "stopped"] ?? ""}`}
    title={<span className="plugin-group__permissions"><ShieldCheck size={14} aria-hidden="true" />{t.permissions}</span>}>
    <div className="plugin-group__permissions">{manifest.permissions.map((permission) =>
      <span key={permission} className="plugin-group__permission">{t.permission[permission] ?? permission}</span>)}</div>
  </SettingsRow>;
}
