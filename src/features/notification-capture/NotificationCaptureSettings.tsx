import { useEffect, useRef, useState } from "react";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { SettingsSelect } from "../../components/settings/SettingsSelect";
import "../../components/settings/SettingsInput.css";
import { X } from "lucide-react";
import "./NotificationCaptureSettings.css";
import { openQQNotificationSettings } from "../messages/qq-notifications/api";
import { useTranslation } from "../../i18n";
import { refreshWhenVisible } from "../../lib/refreshWhenVisible";
import { getCaptureConfig, setCaptureConfig, clearFiltered, removeCaptured, listAppEntries, importCaptureSound, readCaptureSound, getNotificationHistory, clearNotificationHistory, listenCaptureChanged, type CaptureConfig, type AppRule, type Captured, type AppEntry } from "./api";
import { previewAgentSound } from "../agent-status/sounds/player";
import { loadAgentSoundSettings } from "../agent-status/sounds/storage";

/** Any-app capture: edits are kept as a local draft and committed once via Save (diff applied by backend). */
export function NotificationCaptureSettings() {
  const t = useTranslation().settings.messageSources;
  const [original, setOriginal] = useState<CaptureConfig | null>(null);
  const [draft, setDraft] = useState<CaptureConfig>({ enabled: false, apps: [] });
  const [appQuery, setAppQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [entries, setEntries] = useState<AppEntry[]>([]);
  const [history, setHistory] = useState<Captured[]>([]);
  const reload = () => {
    void getCaptureConfig().then((c) => { setOriginal(c); setDraft(c); }).catch(() => {});
    void getNotificationHistory().then(setHistory).catch(() => {});
    void listAppEntries().then(setEntries).catch(() => {});
  };
  useEffect(() => {
    reload();
    let off: (() => void) | undefined;
    let cancelled = false;
    const loadHistory = () => {
      void getNotificationHistory().then((items) => { if (!cancelled) setHistory(items); }).catch(() => {});
    };
    const stopVisibilityRefresh = refreshWhenVisible(loadHistory);
    void listenCaptureChanged(loadHistory).then((unlisten) => {
      if (cancelled) unlisten();
      else off = unlisten;
    }).catch(() => {});
    return () => { cancelled = true; off?.(); stopVisibilityRefresh(); };
  }, []);
  const dirty = original !== null && JSON.stringify(original) !== JSON.stringify(draft);
  const patch = (appId: string, p: Partial<AppRule>) => setDraft((d) => {
    const ex = d.apps.find((a) => a.appId === appId);
    const base: AppRule = ex ?? { appId, capture: true, keywords: [] };
    const merged: AppRule = { ...base, ...p };
    const apps = ex ? d.apps.map((a) => a.appId === appId ? merged : a) : [...d.apps, merged];
    return { ...d, apps };
  });
  const removeApp = (appId: string) => setDraft((d) => ({ ...d, apps: d.apps.filter((a) => a.appId !== appId) }));
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try { await action(); } catch (reason) { setError(String(reason)); }
    finally { setBusy(false); }
  };
  const save = () => void run(async () => {
    await setCaptureConfig(draft);
    setOriginal(draft);
  });
  const reset = () => { if (original) setDraft(original); };
  const rules = draft.apps;
  const filtered = history.filter((item) => item.filtered);
  const options = entries.filter(({ appId, name }) =>
    !rules.some((rule) => rule.appId === appId) &&
    (name + " " + appId).toLowerCase().includes(appQuery.trim().toLowerCase()));
  const nameOf = (id: string) => entries.find((e) => e.appId === id)?.name ?? id;
  return (
    <SettingsGroup title={t.captureTitle} footer={error || t.captureLocalHint}>
      <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      <SettingsToggleRow title={t.captureEnable} checked={draft.enabled} disabled={busy || original === null} onChange={(enabled) => setDraft((d) => ({ ...d, enabled }))} />
      {draft.enabled && rules.map((rule) => (
        <div key={rule.appId} className="notification-capture__app">
          <SettingsToggleRow indent title={nameOf(rule.appId)} checked={rule.capture} onChange={(capture) => patch(rule.appId, { capture })} />
          {rule.capture && <SettingsRow indent title={t.captureSoundMode} control={<SettingsSelect value={rule.captureSound ?? ""} ariaLabel={t.captureSoundMode} options={[{ value: "", label: t.captureSoundFollow }, { value: "agent", label: t.captureSoundAgent }, { value: "custom", label: t.captureSoundCustom }, { value: "off", label: t.captureSoundOff }]} onChange={(v) => patch(rule.appId, { captureSound: v || undefined })} />} />}
          {rule.capture && <SettingsRow indent title={t.captureKeywords} control={<textarea className="settings-input settings-input--area" value={(rule.keywords ?? []).join("\n")} aria-label={t.captureKeywords} onChange={(e) => patch(rule.appId, { keywords: e.target.value.split(/\r?\n/) })} />} />}
          <SettingsRow indent title={nameOf(rule.appId)} control={<SettingsLinkButton ariaLabel={t.captureRemove} onClick={() => removeApp(rule.appId)}><X size={14} aria-hidden="true" /></SettingsLinkButton>} />
        </div>
      ))}
      {draft.enabled && <>
        <SettingsRow title={t.captureFindApp} control={<input className="settings-input" aria-label={t.captureFindApp}
          value={appQuery} onChange={(event) => setAppQuery(event.target.value)} />} />
        <SettingsRow title={t.captureAdd} control={<SettingsSelect value="" ariaLabel={t.captureAdd}
          options={[{ value: "", label: t.captureAdd }, ...options.map(({ appId, name }) => ({ value: appId, label: name }))]}
          onChange={(id) => { if (id) patch(id, { capture: true }); }} />} />
      </>}
      <SettingsRow title={t.captureSystem} control={<SettingsLinkButton onClick={() => void run(() => openQQNotificationSettings(false))}>
        {t.captureSystem}
      </SettingsLinkButton>} />
      {draft.enabled && <CaptureSoundSettings mode={draft.captureSound || "off"} onChange={(captureSound) => setDraft((d) => ({ ...d, captureSound }))} />}
      {original && <SettingsRow title={t.captureSave} control={<><SettingsLinkButton disabled={!dirty} onClick={save}>{t.captureSave}</SettingsLinkButton><SettingsLinkButton disabled={!dirty} onClick={reset}>{t.captureReset}</SettingsLinkButton></>} />}
      </fieldset>
      <SettingsGroup title={t.historyTitle}>
        <SettingsRow title={t.historyClear} control={<SettingsLinkButton disabled={busy || history.length === 0} onClick={() => void run(clearNotificationHistory)}>{t.historyClear}</SettingsLinkButton>} />
        {history.length === 0 ? <p className="notification-capture__empty">{t.historyEmpty}</p> : history.map((h) => (
          <SettingsRow key={h.id} title={`${nameOf(h.appId)} · ${h.title || h.appId}`} description={h.body} control={<SettingsLinkButton ariaLabel={t.captureRemove} onClick={() => void run(() => removeCaptured(h.id))}><X size={14} aria-hidden="true" /></SettingsLinkButton>} />
        ))}
      </SettingsGroup>
      <SettingsGroup title={t.filteredTitle}>
        <SettingsRow title={t.filteredClear} control={<SettingsLinkButton disabled={busy || filtered.length === 0} onClick={() => void run(clearFiltered)}>{t.filteredClear}</SettingsLinkButton>} />
        {filtered.length === 0 ? <p className="notification-capture__empty">{t.filteredEmpty}</p> : filtered.map((f) => (
          <SettingsRow key={f.id} title={f.title || f.appId} description={f.body} control={<SettingsLinkButton ariaLabel={t.captureRemove} onClick={() => void run(() => removeCaptured(f.id))}><X size={14} aria-hidden="true" /></SettingsLinkButton>} />
        ))}
      </SettingsGroup>
    </SettingsGroup>
  );
}
/** Global capture notification sound: agent-completion by default, uploaded audio, or off. */
function CaptureSoundSettings({ mode, onChange }: { mode: string; onChange: (mode: string) => void }) {
  const t = useTranslation().settings.messageSources;
  const [fileName, setFileName] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; if (!f) return; setFileName(f.name);
    const r = new FileReader();
    r.onload = () => { void importCaptureSound(String(r.result)).then(() => onChange("custom")).catch(() => {}); };
    r.readAsDataURL(f);
  };
  const preview = () => {
    if (mode === "custom") { void readCaptureSound().then((u) => { if (u) { const a = new Audio(u); a.volume = 0.8; void a.play().catch(() => {}); } }); }
    else if (mode !== "off") { const s = loadAgentSoundSettings(); void previewAgentSound("complete", s.pack, s.volume); }
  };
  return (
    <SettingsGroup title={t.captureSoundTitle}>
      <SettingsRow title={t.captureSoundMode} control={<SettingsSelect value={mode} ariaLabel={t.captureSoundMode} options={[{ value: "agent", label: t.captureSoundAgent }, { value: "custom", label: t.captureSoundCustom }, { value: "off", label: t.captureSoundOff }]} onChange={onChange} />} />
      <SettingsRow title={t.captureSoundUpload} description={fileName || undefined} control={<><input ref={fileRef} type="file" accept="audio/*" hidden onChange={onFile} /><SettingsLinkButton onClick={() => fileRef.current?.click()}>{t.captureSoundUpload}</SettingsLinkButton></>} />
      <SettingsRow title={t.captureSoundPreview} control={<SettingsLinkButton onClick={preview}>{t.captureSoundPreview}</SettingsLinkButton>} />
    </SettingsGroup>
  );
}
