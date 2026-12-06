import { useEffect, useRef, useState } from "react";
import { Battery, ChevronRight, Headphones, RefreshCw, SlidersHorizontal, Volume2 } from "lucide-react";
import { useLocale, useTranslation } from "../../i18n";
import { hasAudioOutputSettings, islandPanelActions, refreshPlugins, runPluginAction, usePluginAudioOutputs, usePlugins } from "../plugins";
import "./DeviceDashboard.css";
import "./WirelessBatteryDashboard.css";

export function WirelessBatteryDashboard({ onOpenSettings }: { onOpenSettings: () => void }) {
  const allText = useTranslation();
  const t = allText.deviceBattery;
  const { locale } = useLocale();
  const { registry, live } = usePlugins();
  const plugin = registry.installed["wireless-battery"];
  const state = live["wireless-battery"];
  const active = Boolean(plugin?.enabled && state?.status === "running");
  const speaker = String(plugin?.settings["speaker-output"] ?? "");
  const headset = String(plugin?.settings["headset-output"] ?? "");
  const supportsAudio = Boolean(plugin && hasAudioOutputSettings(plugin.manifest.id, plugin.manifest));
  const publishedOutput = state?.panel?.rows.find((row) => row.id === "audio-output")?.detail;
  const audio = usePluginAudioOutputs("wireless-battery", active && supportsAudio, speaker, headset, publishedOutput);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const inFlight = useRef(false);
  useEffect(() => () => { generation.current += 1; }, []);
  if (!plugin?.enabled) return null;
  const panel = state?.panel;
  // API v1 publishes these scan states as localized notes; the RPC only queues a refresh.
  const readingNote = panel?.note === "正在读取设备" || panel?.note === "Reading devices";
  const reading = active && readingNote;
  const refreshing = reading || pending === "refresh";
  const note = readingNote || panel?.note === "BatteryHub" ? null : panel?.note;
  const rows = panel?.rows.filter((row) => row.id !== "audio-output") ?? [];
  const actions = islandPanelActions(panel).filter((id) => plugin.manifest.actions.some((action) => action.id === id));
  const audioBlocked = !active || audio.busy;
  const blocked = audioBlocked || Boolean(pending) || reading;
  const current = audio.snapshot?.devices.find((device) => device.id === audio.snapshot?.currentId)?.name ?? t.unknown;
  const audioError = audio.error === "rollback-failed" ? t.restoreFailed : audio.error === "switch-failed" ? t.switchFailed
    : audio.error === "unbound" ? t.chooseOutputs : audio.error === "disconnected" ? t.outputDisconnected : t.audioUnavailable;
  const waiting = state?.status === "failed" ? allText.settings.plugins.status.failed : allText.pluginPanel.waiting;
  const run = async (action: string) => {
    if (blocked || inFlight.current || !actions.includes(action)) return;
    const version = generation.current;
    inFlight.current = true;
    setPending(action);
    setError("");
    try {
      await runPluginAction(plugin.manifest.id, action);
      await refreshPlugins();
      if (action === "refresh" && supportsAudio && version === generation.current) await audio.request();
    } catch (failure) {
      if (version === generation.current) setError(`${allText.pluginPanel.failed}: ${String(failure)}`);
    } finally {
      inFlight.current = false;
      if (version === generation.current) setPending(null);
    }
  };
  return <section className="device-dashboard wireless-battery-dashboard" aria-label={plugin.manifest.name[locale === "zh-CN" ? "zh-CN" : "en"]}>
    <div className="device-dashboard__cards" aria-busy={refreshing}>
      {rows.map((row) => {
        const cached = ["暂时读取失败 · 显示上次电量", "Reading temporarily failed · Showing last reading"].find((text) => row.detail?.endsWith(text));
        const detail = cached ? row.detail?.slice(0, -cached.length).replace(/ · $/, "") : row.detail;
        return <article className="device-dashboard__card" key={row.id} data-tone={row.tone}>
        <div className="device-dashboard__card-top"><Battery size={20} strokeWidth={1.5} aria-hidden="true" /><span className="device-dashboard__name" title={row.title}>{row.title}</span></div>
        <div className="device-dashboard__level"><span>{row.percent === null ? <span className="device-dashboard__unknown">{t.unknown}</span> : <>{Math.round(row.percent)}<span className="device-dashboard__percent">%</span></>}</span>{cached && <span className="wireless-battery-dashboard__cached">{cached}</span>}</div>
        {row.percent !== null && <div className="device-dashboard__meter" role="progressbar" aria-label={row.title} aria-valuenow={row.percent} aria-valuemin={0} aria-valuemax={100}>
          <span style={{ width: `${row.percent}%` }} />
        </div>}
        {detail && <span className="device-dashboard__status" title={detail}>{detail}</span>}
      </article>;
      })}
      {!rows.length && <div className="device-dashboard__empty" role="status"><Battery size={28} strokeWidth={1.5} aria-hidden="true" /><span>{note || (panel ? t.empty : waiting)}</span></div>}
    </div>
    {rows.length > 0 && note && <p className="wireless-battery-dashboard__note">{note}</p>}
    {supportsAudio && <div className="device-dashboard__audio">
      <div className="device-dashboard__audio-title"><span>{t.current}</span><span title={current}>{current}</span></div>
      <div className="device-dashboard__outputs" role="group" aria-label={t.switchOutput}>
        {(["speaker", "headset"] as const).map((role) => {
          const id = role === "speaker" ? speaker : headset;
          const Icon = role === "speaker" ? Volume2 : Headphones;
          const available = id && speaker !== headset && audio.snapshot?.devices.some((device) => device.id === id);
          return <button type="button" key={role} aria-pressed={Boolean(id && audio.snapshot?.currentId === id)}
            disabled={audioBlocked || !available || !actions.includes(`switch-${role}`)} onClick={() => { void audio.request(`switch-${role}`); }}>
            <Icon size={17} strokeWidth={1.5} aria-hidden="true" /><span>{t[role]}</span></button>;
        })}
      </div>
    </div>}
    {(error || audio.failed) && <p className="device-dashboard__error" role="alert">{error || audioError}</p>}
    <footer className="device-dashboard__footer">
      <button type="button" disabled={blocked || !actions.includes("refresh")} onClick={() => { void run("refresh"); }}><RefreshCw size={14} aria-hidden="true" />{refreshing ? t.refreshing : t.refresh}</button>
      {actions.includes("next") && <button type="button" disabled={blocked} title={panel?.headline} onClick={() => { void run("next"); }}><ChevronRight size={14} aria-hidden="true" />{plugin.manifest.actions.find((action) => action.id === "next")?.label[locale === "zh-CN" ? "zh-CN" : "en"]}</button>}
      <button type="button" onClick={onOpenSettings}><SlidersHorizontal size={14} aria-hidden="true" />{t.deviceSettings}</button>
    </footer>
  </section>;
}
