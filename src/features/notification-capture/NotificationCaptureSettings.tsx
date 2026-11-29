import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { SettingsGroup } from "../../components/settings/SettingsGroup";
import { SettingsToggleRow } from "../../components/settings/SettingsToggleRow";
import { SettingsRow } from "../../components/settings/SettingsRow";
import { SettingsLinkButton } from "../../components/settings/SettingsLinkButton";
import { SettingsSelect } from "../../components/settings/SettingsSelect";
import "../../components/settings/SettingsInput.css";
import "./NotificationCaptureSettings.css";
import "./AppPicker.css";
import { useTranslation } from "../../i18n";
import { getCaptureConfig, setCaptureConfig, getCaptured, clearFiltered, removeCaptured, listKnownApps, listAppEntries, patchAppRule, importCaptureSound, readCaptureSound, getNotificationHistory, clearNotificationHistory, listenCaptureChanged, type CaptureConfig, type AppRule, type Captured, type AppEntry } from "./api";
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
  const [history, setHistory] = useState<Captured[]>([]);
  const reload = () => {
    void getCaptureConfig().then((c) => { setOriginal(c); setDraft(c); }).catch(() => {});
    void getCaptured(true).then(setFiltered).catch(() => {});
    void getNotificationHistory().then(setHistory).catch(() => {});
    void listKnownApps().then(setKnown).catch(() => {});
    void listAppEntries().then(setEntries).catch(() => {});
  };
  useEffect(() => { reload(); let off: (() => void) | undefined; void listenCaptureChanged(() => { void getNotificationHistory().then(setHistory).catch(() => {}); }).then((u) => { off = u; }); return () => off?.(); }, []);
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
          {rule.capture && <SettingsRow indent title={t.captureSoundMode} control={<SettingsSelect value={rule.captureSound ?? ""} ariaLabel={t.captureSoundMode} options={[{ value: "", label: t.captureSoundFollow }, { value: "agent", label: t.captureSoundAgent }, { value: "custom", label: t.captureSoundCustom }, { value: "off", label: t.captureSoundOff }]} onChange={(v) => patch(rule.appId, { captureSound: v || undefined })} />} />}
          {rule.capture && <SettingsRow indent title={t.captureKeywords} control={<textarea className="settings-input settings-input--area" value={(rule.keywords ?? []).join("\n")} placeholder={"keyword1\nkeyword2"} onChange={(e) => patch(rule.appId, { keywords: e.target.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean) })} />} />}
          <SettingsRow indent title={nameOf(rule.appId)} control={<SettingsLinkButton onClick={() => removeApp(rule.appId)}>✕</SettingsLinkButton>} />
        </div>
      ))}
      {draft.enabled && <SettingsRow title={t.captureAdd} control={<AppPicker options={options} nameOf={nameOf} onPick={(id) => patch(id, { capture: true })} />} />}
      {draft.enabled && <CaptureSoundSettings />}
      {draft.enabled && <SettingsRow title={t.captureSave} control={<><SettingsLinkButton disabled={!dirty} onClick={save}>{t.captureSave}</SettingsLinkButton><SettingsLinkButton disabled={!dirty} onClick={reset}>{t.captureReset}</SettingsLinkButton></>} />}
      <SettingsGroup title={t.historyTitle}>
        <SettingsRow title={t.historyClear} control={<SettingsLinkButton onClick={() => void clearNotificationHistory().then(reload)}>{t.historyClear}</SettingsLinkButton>} />
        {history.length === 0 ? <p className="notification-capture__empty">{t.historyEmpty}</p> : history.map((h) => (
          <SettingsRow key={h.id} title={`${nameOf(h.appId)} · ${h.title || h.appId}`} description={h.body} control={<SettingsLinkButton onClick={() => void removeCaptured(h.id).then(reload)}>✕</SettingsLinkButton>} />
        ))}
      </SettingsGroup>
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
  const [fileName, setFileName] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => { void getCaptureConfig().then((c) => setMode(c.captureSound ?? "agent")).catch(() => {}); }, []);
  const save = (m: string) => { setMode(m); void getCaptureConfig().then((c) => setCaptureConfig({ ...c, captureSound: m })).catch(() => {}); };
  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; if (!f) return; setFileName(f.name);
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
      <SettingsRow title={t.captureSoundMode} control={<SettingsSelect value={mode} ariaLabel={t.captureSoundMode} options={[{ value: "agent", label: t.captureSoundAgent }, { value: "custom", label: t.captureSoundCustom }, { value: "off", label: t.captureSoundOff }]} onChange={(v) => save(v)} />} />
      <SettingsRow title={t.captureSoundUpload} description={fileName || undefined} control={<><input ref={fileRef} type="file" accept="audio/*" hidden onChange={onFile} /><SettingsLinkButton onClick={() => fileRef.current?.click()}>{t.captureSoundUpload}</SettingsLinkButton></>} />
      <SettingsRow title={t.captureSoundPreview} control={<SettingsLinkButton onClick={preview}>{t.captureSoundPreview}</SettingsLinkButton>} />
    </SettingsGroup>
  );
}
/** Per-app capture sound mode (agent completion / custom / off / follow global), for QQ & WeChat too. */
export function CaptureSoundMode({ appId }: { appId: string }) {
  const t = useTranslation().settings.messageSources;
  const [config, setConfig] = useState<CaptureConfig>({ enabled: false, apps: [] });
  useEffect(() => { void getCaptureConfig().then(setConfig).catch(() => {}); }, []);
  const rule = config.apps.find((a) => a.appId.toLowerCase() === appId.toLowerCase());
  const save = (v: string) => { void patchAppRule(appId, { captureSound: v || undefined }, true).then(setConfig).catch(() => {}); };
  return <SettingsRow indent title={t.captureSoundMode} control={<SettingsSelect value={rule?.captureSound ?? ""} ariaLabel={t.captureSoundMode} options={[{ value: "", label: t.captureSoundFollow }, { value: "agent", label: t.captureSoundAgent }, { value: "custom", label: t.captureSoundCustom }, { value: "off", label: t.captureSoundOff }]} onChange={save} />} />;
}
/** Per-app "record to notification history" (capture), for QQ & WeChat which the general list hides. */
export function CaptureHistory({ appId }: { appId: string }) {
  const t = useTranslation().settings.messageSources;
  const [config, setConfig] = useState<CaptureConfig>({ enabled: false, apps: [] });
  useEffect(() => { void getCaptureConfig().then(setConfig).catch(() => {}); }, []);
  const rule = config.apps.find((a) => a.appId.toLowerCase() === appId.toLowerCase());
  const save = (capture: boolean) => { void patchAppRule(appId, { capture }, true).then(setConfig).catch(() => {}); };
  return <SettingsToggleRow indent title={t.captureHistory} checked={rule?.capture ?? false} onChange={save} />;
}
/** Searchable, wide, window-centered app picker: first row is a type-to-filter input. */
function AppPicker({ options, nameOf, onPick }: { options: string[]; nameOf: (id: string) => string; onPick: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const trigRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = trigRef.current?.getBoundingClientRect();
      const m = menuRef.current;
      if (!r || !m) return;
      m.style.position = "fixed";
      m.style.top = `${r.bottom + 6}px`;
      m.style.left = "50%";
      m.style.right = "auto";
      m.style.transform = "translateX(-50%)";
      m.style.width = "min(420px, calc(100vw - 32px))";
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open]);
  const filtered = options.filter((id) => `${nameOf(id)} ${id}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="app-picker">
      <button ref={trigRef} type="button" className="settings-input app-picker__trigger" onClick={() => setOpen((o) => !o)}>选择应用…</button>
      {open && (
        <div ref={menuRef} className="app-picker__menu">
          <input className="app-picker__filter" autoFocus placeholder="输入筛选应用" value={q} onChange={(e) => setQ(e.target.value)} />
          <ul className="app-picker__list" role="listbox">
            {filtered.map((id) => (
              <li key={id}><button type="button" className="app-picker__option" onClick={() => { onPick(id); setOpen(false); setQ(""); }}>{nameOf(id)}</button></li>
            ))}
            {filtered.length === 0 && <li className="app-picker__empty">无匹配</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
