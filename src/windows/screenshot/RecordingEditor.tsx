import { useEffect, useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import type { recordingText } from "../../i18n/sections/settings/recording";
import { exportRecording, openRecordingPreview } from "../../features/screenshot/recording/api";

export function RecordingEditor({ id, t, elapsedMs, defaultFolder, onSave, discard }: {
  id: number; t: ReturnType<typeof recordingText>; elapsedMs?: number; defaultFolder?: string; onSave: (path: string) => void; discard: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [preview, setPreview] = useState<{ path: string; suggestedName: string }>();
  const [trimmed, setTrimmed] = useState(false);
  const [duration, setDuration] = useState((elapsedMs ?? 0) / 1000);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState((elapsedMs ?? 0) / 1000);
  const [width, setWidth] = useState(480);
  const [fps, setFps] = useState(10);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    void openRecordingPreview(id).then((item) => { if (alive) setPreview(item); })
      .catch((error) => { if (alive) setError(String(error)); });
    return () => { alive = false; };
  }, [id]);
  const seek = (value: number) => { if (video.current && Number.isFinite(video.current.duration)) video.current.currentTime = value; };
  const run = async (gif: boolean) => {
    if (busy || !preview) return;
    setBusy(true);
    setError("");
    const extension = gif ? "gif" : "mp4";
    const name = preview.suggestedName + "." + extension;
    try {
      const target = await save({ title: t.saveAs, defaultPath: defaultFolder ? defaultFolder + "/" + name : name,
        filters: [{ name: extension.toUpperCase(), extensions: [extension] }] });
      if (!target) return;
      video.current?.pause();
      const whole = !gif && (!trimmed || (start === 0 && end === duration));
      const fromMs = whole ? 0 : Math.round(start * 1000);
      const toMs = whole && elapsedMs ? elapsedMs : Math.round(end * 1000);
      const path = await exportRecording(id, fromMs, toMs, gif ? { width, fps } : null, target);
      onSave(path);
    } catch (error) {
      setError(String(error));
    } finally {
      setBusy(false);
    }
  };
  return <>
    {preview && <video ref={video} src={convertFileSrc(preview.path)} controls preload="metadata" onLoadedMetadata={(e) => {
      const length = e.currentTarget.duration;
      if (Number.isFinite(length) && length > 0) { setDuration(length); setEnd(length); }
    }} onError={() => setError(t.playbackError)} />}
    <div className="recording-panel__grid">
      <label>{t.trimStart}<input aria-label={t.trimStart} type="range" min={0} max={Math.max(0, end - 0.05)} step={0.01}
        value={start} onChange={(e) => { const at = Number(e.target.value); setTrimmed(true); setStart(at); seek(at); }} /><output>{start.toFixed(2)}</output></label>
      <label>{t.trimEnd}<input aria-label={t.trimEnd} type="range" min={Math.min(duration, start + 0.05)} max={duration} step={0.01}
        value={end} onChange={(e) => { const at = Number(e.target.value); setTrimmed(true); setEnd(at); seek(at); }} /><output>{end.toFixed(2)}</output></label>
      <label>{t.gifWidth}<select value={width} onChange={(e) => setWidth(Number(e.target.value))}>{[320, 480, 640, 960].map((value) => <option key={value}>{value}</option>)}</select></label>
      <label>{t.gifFps}<select value={fps} onChange={(e) => setFps(Number(e.target.value))}>{[6, 10, 15].map((value) => <option key={value}>{value}</option>)}</select></label>
    </div>
    <div className="recording-panel__actions">
      <button disabled={busy || !preview || end <= start} onClick={() => void run(false)}>{t.saveAs}</button>
      <button disabled={busy || !preview || end <= start || end - start > 15} title={end - start > 15 ? t.gifLimit : undefined} onClick={() => void run(true)}>{t.exportGif}</button>
      <button disabled={busy} onClick={() => { video.current?.pause(); discard(); }}>{t.discard}</button>
    </div>
    {busy && <span role="status">{t.exporting}</span>}
    {error && <p className="recording-panel__error" role="alert">{error}</p>}
  </>;
}
