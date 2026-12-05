import { SettingsRow } from "../../components/settings/SettingsRow";
import { SettingsSelect } from "../../components/settings/SettingsSelect";
import { SettingsChoice } from "../../components/settings/SettingsChoice";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { useTranslation } from "../../i18n";
import type { InstalledPlugin } from "./api";
import { usePluginAudioOutputs } from "./usePluginAudioOutputs";

/** Host-owned audio controls; IDs remain saved settings, never user-facing text. */
export function PluginAudioOutputSettings({ plugin, active, disabled, onSave }: {
  plugin: InstalledPlugin; active: boolean; disabled: boolean; onSave: (key: string, id: string) => void;
}) {
  const allText = useTranslation();
  const t = allText.deviceBattery;
  const speaker = String(plugin.settings["speaker-output"] ?? "");
  const headset = String(plugin.settings["headset-output"] ?? "");
  const { snapshot, busy, failed, request } = usePluginAudioOutputs(plugin.manifest.id, active, speaker, headset);
  const outputs = snapshot?.devices ?? [];
  const blocked = disabled || !active || busy;
  const errorText = snapshot?.error === "rollback-failed" ? t.restoreFailed : snapshot?.error === "switch-failed" ? t.switchFailed
    : snapshot?.error === "unbound" ? t.chooseOutputs : snapshot?.error === "disconnected" ? t.outputDisconnected : t.audioUnavailable;
  const selected = speaker !== headset
    ? speaker && snapshot?.currentId === speaker ? "speaker" : headset && snapshot?.currentId === headset ? "headset" : ""
    : "";
  const roles = [{ role: "speaker", key: "speaker-output", id: speaker, other: headset }, { role: "headset", key: "headset-output", id: headset, other: speaker }] as const;
  return <>
    {roles.map(({ role, key, id, other }) => {
      const options = [{ value: "", label: t.bind }, ...outputs.filter((output) => output.id !== other || output.id === id).map((output) => ({ value: output.id, label: output.name }))];
      if (id && !options.some((option) => option.value === id)) options.push({ value: id, label: `${t[role]} · ${t.unknown}` });
      return <SettingsRow key={key} title={t[role]} control={<SettingsSelect ariaLabel={t[role]} value={id} disabled={blocked}
        options={options} onChange={(value) => onSave(key, value)} />} />;
    })}
    <SettingsRow title={t.switchOutput} description={t.trust}>
      <SettingsChoice ariaLabel={t.switchOutput} value={selected}
        options={roles.map(({ role, id, other }) => ({ value: role, label: t[role], disabled: blocked || !id || id === other || !outputs.some((output) => output.id === id) }))}
        onChange={(role) => { if (role === "speaker" || role === "headset") void request(`switch-${role}`); }} />
    </SettingsRow>
    <SettingsRow title={t.current} description={outputs.find((output) => output.id === snapshot?.currentId)?.name ?? t.unknown}
      control={<SettingsLinkButton disabled={blocked} onClick={() => { void request(); }}>{t.refresh}</SettingsLinkButton>} />
    {failed && <div role="alert"><SettingsRow title={allText.pluginPanel.failed} description={errorText} /></div>}
  </>;
}
