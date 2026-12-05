import { useEffect, useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import type { recordingText } from "../../i18n/sections/settings/recording";
import { exportRecording, openRecordingPreview } from "../../features/screenshot/recording/api";

export function RecordingEditor({ id, t, elapsedMs, onExport }: {
  id: number; t: ReturnType<typeof recordingText>; elapsedMs?: number; onExport: (path: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [source, setSource] = useState("");
  const [duration, setDuration] = useState((elapsedMs ?? 0) / 1000);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState((elapsedMs ?? 0) / 1000);
  const [width, setWidth] = useState(480);
  const [fps, setFps] = useState(10);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    void openRecordingPreview(id).then((path) => { if (alive) setSource(convertFileSrc(path)); })
      .catch((error) => { if (alive) setError(String(error)); });
    return () => { alive = false; };
  }, [id]);
  const seek = (value: number) => { if (video.current && Number.isFinite(video.current.duration)) video.current.currentTime = value; };
  const run = (gif: boolean) => {
    if (busy) return;
    setBusy(true);
    setError("");
    void exportRecording(id, Math.round(start * 1000), Math.round(end * 1000), gif ? { width, fps } : null)
      .then(onExport).catch((error) => setError(String(error))).finally(() => setBusy(false));
  };
  return <>
    {source && <video ref={video} src={source} controls preload="metadata" onLoadedMetadata={(e) => {
      const length = e.currentTarget.duration;
      if (Number.isFinite(length) && length > 0) { setDuration(length); setEnd(length); }
    }} onError={() => setError(t.playbackError)} />}
    <div className="recording-panel__grid">
      <label>{t.trimStart}<input aria-label={t.trimStart} type="range" min={0} max={Math.max(0, end - 0.05)} step={0.01}
        value={start} onChange={(e) => { const at = Number(e.target.value); setStart(at); seek(at); }} /><output>{start.toFixed(2)}</output></label>
      <label>{t.trimEnd}<input aria-label={t.trimEnd} type="range" min={Math.min(duration, start + 0.05)} max={duration} step={0.01}
        value={end} onChange={(e) => { const at = Number(e.target.value); setEnd(at); seek(at); }} /><output>{end.toFixed(2)}</output></label>
      <label>{t.gifWidth}<select value={width} onChange={(e) => setWidth(Number(e.target.value))}>{[320, 480, 640, 960].map((value) => <option key={value}>{value}</option>)}</select></label>
      <label>{t.gifFps}<select value={fps} onChange={(e) => setFps(Number(e.target.value))}>{[6, 10, 15].map((value) => <option key={value}>{value}</option>)}</select></label>
    </div>
    <div className="recording-panel__actions">
      <button disabled={busy || end <= start} onClick={() => run(false)}>{t.exportMp4}</button>
      <button disabled={busy || end <= start || end - start > 15} title={end - start > 15 ? t.gifLimit : undefined} onClick={() => run(true)}>{t.exportGif}</button>
    </div>
    {busy && <span role="status">{t.exporting}</span>}
    {error && <p className="recording-panel__error" role="alert">{error}</p>}
  </>;
}
