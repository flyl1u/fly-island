import { useEffect, useState } from "react";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import "../../components/settings/SettingsInput.css";
import { useTranslation } from "../../i18n";
import { getCaptureConfig, setCaptureConfig, getCaptured, clearFiltered, removeCaptured, listKnownApps, listAppEntries, patchAppRule, importCaptureSound, readCaptureSound, type CaptureConfig, type AppRule, type Captured, type AppEntry } from "./api";
import { previewAgentSound } from "../agent-status/sounds/player";
import { loadAgentSoundSettings } from "../agent-status/sounds/storage";

const isBuiltin = (id: string) => /^(qq|wechat|weixin)$/i.test(id);

/** Any-app capture: edits are kept as a local draft and committed once via Save (diff applied by backend). */
export function NotificationCaptureSettings() {
  const t = useTranslation().settings.messageSources;
  const [original, setOriginal] = useState<CaptureConfig | null>(null);
  const [draft, setDraft] = useState<CaptureConfig>({ enabled: false, apps: [] });
  const [known, setKnown] = useState<string[]>([]);
  const [entries, setEntries] = useState<AppEntry[]>([]);
  const [filtered, setFiltered] = useState<Captured[]>([]);
  const [newApp, setNewApp] = useState("");
  const reload = () => {
    void getCaptureConfig().then((c) => { setOriginal(c); setDraft(c); }).catch(() => {});
    void getCaptured(true).then(setFiltered).catch(() => {});
    void listKnownApps().then(setKnown).catch(() => {});
    void listAppEntries().then(setEntries).catch(() => {});
  };
  useEffect(() => { reload(); }, []);
  const dirty = original !== null && JSON.stringify(original) !== JSON.stringify(draft);
  const patch = (appId: string, p: Partial<AppRule>) => setDraft((d) => {
    const ex = d.apps.find((a) => a.appId === appId);
    const base: AppRule = ex ?? { appId, capture: true, intercept: false, sound: true, keywords: [] };
    const merged: AppRule = { ...base, ...p };
    const apps = ex ? d.apps.map((a) => a.appId === appId ? merged : a) : [...d.apps, merged];
    return { ...d, apps };
  });
  const removeApp = (appId: string) => setDraft((d) => ({ ...d, apps: d.apps.filter((a) => a.appId !== appId) }));
  const save = () => { void setCaptureConfig(draft).then(() => setOriginal(draft)).catch(() => {}); };
  const reset = () => { if (original) setDraft(original); };
  const rules = draft.apps.filter((a) => !isBuiltin(a.appId));
  const options = Array.from(new Set([...known, ...draft.apps.map((a) => a.appId)])).filter((id) => !isBuiltin(id));
  const nameOf = (id: string) => entries.find((e) => e.appId === id)?.name ?? id;
  return (
    <SettingsGroup title={t.captureTitle}>
      <SettingsToggleRow title={t.captureEnable} checked={draft.enabled} onChange={(enabled) => setDraft((d) => ({ ...d, enabled }))} />
      {draft.enabled && rules.map((rule) => (
        <div key={rule.appId} className="notification-capture__app">
          <SettingsToggleRow indent title={nameOf(rule.appId)} checked={rule.capture} onChange={(capture) => patch(rule.appId, { capture })} />
          {rule.capture && <SettingsToggleRow indent title={t.captureIntercept} checked={rule.intercept} onChange={(intercept) => patch(rule.appId, { intercept })} />}
          {rule.capture && <SettingsToggleRow indent title={t.captureSound} checked={rule.sound ?? true} onChange={(sound) => patch(rule.appId, { sound })} />}
          {rule.capture && <SettingsRow indent title={t.captureKeywords} control={<textarea className="settings-input settings-input--area" value={(rule.keywords ?? []).join("\n")} placeholder={"keyword1\nkeyword2"} onChange={(e) => patch(rule.appId, { keywords: e.target.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean) })} />} />}
          <SettingsRow indent title={nameOf(rule.appId)} control={<SettingsLinkButton onClick={() => removeApp(rule.appId)}>✕</SettingsLinkButton>} />
        </div>
      ))}
      {draft.enabled && <SettingsRow title={t.captureAdd} control={<><select className="settings-input" value={newApp} onChange={(e) => setNewApp(e.target.value)}><option value="">…</option>{options.map((id) => <option key={id} value={id}>{nameOf(id)}</option>)}</select><SettingsLinkButton onClick={() => { if (newApp.trim()) { patch(newApp.trim(), { capture: true }); setNewApp(""); } }}>{t.captureAdd}</SettingsLinkButton></>} />}
      {draft.enabled && <CaptureSoundSettings />}
      {draft.enabled && <SettingsRow title={t.captureSave} control={<><SettingsLinkButton disabled={!dirty} onClick={save}>{t.captureSave}</SettingsLinkButton><SettingsLinkButton disabled={!dirty} onClick={reset}>{t.captureReset}</SettingsLinkButton></>} />}
      <SettingsGroup title={t.filteredTitle}>
        <SettingsRow title={t.filteredClear} control={<SettingsLinkButton onClick={() => void clearFiltered().then(reload)}>{t.filteredClear}</SettingsLinkButton>} />
        {filtered.length === 0 ? <p className="notification-capture__empty">{t.filteredEmpty}</p> : filtered.map((f) => (
          <SettingsRow key={f.id} title={f.title || f.appId} description={f.body} control={<SettingsLinkButton onClick={() => void removeCaptured(f.id).then(reload)}>✕</SettingsLinkButton>} />
        ))}
      </SettingsGroup>
    </SettingsGroup>
  );
}
export function CaptureKeywords({ appId }: { appId: string }) {
  const t = useTranslation().settings.messageSources;
  const [config, setConfig] = useState<CaptureConfig>({ enabled: false, apps: [] });
  useEffect(() => { void getCaptureConfig().then(setConfig).catch(() => {}); }, []);
  const rule = config.apps.find((a) => a.appId.toLowerCase() === appId.toLowerCase());
  const save = (keywords: string[]) => { void patchAppRule(appId, { keywords }, true).then(setConfig).catch(() => {}); };
  return <SettingsRow indent title={t.captureKeywords} control={<textarea className="settings-input settings-input--area" value={(rule?.keywords ?? []).join("\n")} placeholder={"keyword1\nkeyword2"} onChange={(e) => save(e.target.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean))} />} />;
}

export function CaptureIntercept({ appId }: { appId: string }) {
  const t = useTranslation().settings.messageSources;
  const [config, setConfig] = useState<CaptureConfig>({ enabled: false, apps: [] });
  useEffect(() => { void getCaptureConfig().then(setConfig).catch(() => {}); }, []);
  const rule = config.apps.find((a) => a.appId.toLowerCase() === appId.toLowerCase());
  const save = (intercept: boolean) => { void patchAppRule(appId, { intercept }, true).then(setConfig).catch(() => {}); };
  return <SettingsToggleRow indent title={t.captureIntercept} checked={rule?.intercept ?? false} onChange={save} />;
}

export function CaptureSound({ appId }: { appId: string }) {
  const t = useTranslation().settings.messageSources;
  const [config, setConfig] = useState<CaptureConfig>({ enabled: false, apps: [] });
  useEffect(() => { void getCaptureConfig().then(setConfig).catch(() => {}); }, []);
  const rule = config.apps.find((a) => a.appId.toLowerCase() === appId.toLowerCase());
  const save = (sound: boolean) => { void patchAppRule(appId, { sound }, true).then(setConfig).catch(() => {}); };
  return <SettingsToggleRow indent title={t.captureSound} checked={rule?.sound ?? true} onChange={save} />;
}
/** Global capture notification sound: agent-completion by default, uploaded audio, or off. */
export function CaptureSoundSettings() {
  const t = useTranslation().settings.messageSources;
  const [mode, setMode] = useState("agent");
  useEffect(() => { void getCaptureConfig().then((c) => setMode(c.captureSound ?? "agent")).catch(() => {}); }, []);
  const save = (m: string) => { setMode(m); void getCaptureConfig().then((c) => setCaptureConfig({ ...c, captureSound: m })).catch(() => {}); };
  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => { void importCaptureSound(String(r.result)).then(() => save("custom")).catch(() => {}); };
    r.readAsDataURL(f);
  };
  const preview = () => {
    if (mode === "custom") { void readCaptureSound().then((u) => { if (u) { const a = new Audio(u); a.volume = 0.8; void a.play().catch(() => {}); } }); }
    else if (mode !== "off") { const s = loadAgentSoundSettings(); void previewAgentSound("complete", s.pack, s.volume); }
  };
  return (
    <SettingsGroup title={t.captureSoundTitle}>
      <SettingsRow title={t.captureSoundMode} control={<select className="settings-input" value={mode} onChange={(e) => save(e.target.value)}><option value="agent">{t.captureSoundAgent}</option><option value="custom">{t.captureSoundCustom}</option><option value="off">{t.captureSoundOff}</option></select>} />
      <SettingsRow title={t.captureSoundUpload} control={<input type="file" accept="audio/*" onChange={onFile} />} />
      <SettingsRow title={t.captureSoundPreview} control={<SettingsLinkButton onClick={preview}>{t.captureSoundPreview}</SettingsLinkButton>} />
    </SettingsGroup>
  );
}