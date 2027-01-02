import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { loadSettings, STORAGE_KEY } from "../../features/appearance/storage";
import type { recordingText } from "../../i18n/sections/settings/recording";
import { copyRecording, exportRecording, openRecordingPreview } from "../../features/screenshot/recording/api";
import { RECORDING_GIF_FPS, RECORDING_GIF_WIDTHS, type RecordingPreferences } from "../../features/screenshot/storage";
import { updateRecordingPreferences, updateScreenshotSettings, useScreenshotSettings } from "../../features/screenshot/useScreenshotSettings";
import { openSettingsWindow } from "../settings/api";

function subscribeShelfEnabled(listener: () => void) {
  const onStorage = (event: StorageEvent) => { if (!event.key || event.key === STORAGE_KEY) listener(); };
  window.addEventListener("storage", onStorage);
  window.addEventListener("focus", listener);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("focus", listener);
  };
}
const readShelfEnabled = () => loadSettings().shelfEnabled;

export function RecordingEditor({ id, t, elapsedMs, defaultFolder, onSave, discard }: {
  id: number; t: ReturnType<typeof recordingText>; elapsedMs?: number; defaultFolder?: string; onSave: (path: string) => void; discard: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const { recordingCopyToShelf, recordingPreferences } = useScreenshotSettings();
  const { gifWidth: width, gifFps: fps } = recordingPreferences;
  const shelfEnabled = useSyncExternalStore(subscribeShelfEnabled, readShelfEnabled, readShelfEnabled);
  const [preview, setPreview] = useState<{ path: string; suggestedName: string }>();
  const [trim, setTrim] = useState(() => {
    const length = (elapsedMs ?? 0) / 1000;
    return { duration: length, start: 0, end: length, touched: false };
  });
  const [feedback, setFeedback] = useState<{ busy: "copy" | "save" | null; notice: string; error: string }>({
    busy: null, notice: "", error: "",
  });
  useEffect(() => {
    let alive = true;
    void openRecordingPreview(id).then((item) => { if (alive) setPreview(item); })
      .catch((error) => { if (alive) setFeedback({ busy: null, notice: "", error: String(error) }); });
    return () => { alive = false; };
  }, [id]);

  const busy = feedback.busy !== null;
  const seek = (value: number) => { if (video.current && Number.isFinite(video.current.duration)) video.current.currentTime = value; };
  const clipRange = (animated: boolean, format: "gif" | "apng" = "gif") => {
    const whole = !animated && (!trim.touched || (trim.start === 0 && trim.end === trim.duration));
    const fromMs = whole ? 0 : Math.round(trim.start * 1000);
    const toMs = whole && elapsedMs ? elapsedMs : Math.round(trim.end * 1000);
    return { fromMs, toMs, gifOptions: animated ? { width, fps, format } : null };
  };

  const runSave = async (format: "mp4" | "gif" | "apng") => {
    if (busy || !preview) return;
    setFeedback({ busy: "save", notice: "", error: "" });
    const extension = format;
    const name = preview.suggestedName + "." + extension;
    try {
      const target = await save({ title: t.saveAs, defaultPath: defaultFolder ? defaultFolder + "/" + name : name,
        filters: [{ name: extension.toUpperCase(), extensions: [extension] }] });
      if (!target) { setFeedback({ busy: null, notice: "", error: "" }); return; }
      video.current?.pause();
      const { fromMs, toMs, gifOptions } = clipRange(format !== "mp4", format === "apng" ? "apng" : "gif");
      const path = await exportRecording(id, fromMs, toMs, gifOptions, target);
      setFeedback({ busy: null, notice: "", error: "" });
      onSave(path);
    } catch (error) {
      setFeedback({ busy: null, notice: "", error: String(error) });
    }
  };

  const runCopy = async (format: "mp4" | "gif" | "apng") => {
    if (busy || !preview) return;
    setFeedback({ busy: "copy", notice: "", error: "" });
    try {
      const { fromMs, toMs, gifOptions } = clipRange(format !== "mp4", format === "apng" ? "apng" : "gif");
      const result = await copyRecording(id, fromMs, toMs, gifOptions, shelfEnabled && recordingCopyToShelf);
      setFeedback({ busy: null, notice: result.shelved ? t.copiedWithShelf : t.copied, error: "" });
    } catch (error) {
      setFeedback({ busy: null, notice: "", error: String(error) });
    }
  };

  const invalidRange = trim.end <= trim.start;
  const overGifLimit = trim.end - trim.start > 15;
  return <>
    {preview && <video ref={video} src={convertFileSrc(preview.path)} controls preload="metadata" onLoadedMetadata={(e) => {
      const length = e.currentTarget.duration;
      if (Number.isFinite(length) && length > 0) setTrim((prev) => ({ ...prev, duration: length, end: length }));
    }} onError={() => setFeedback((prev) => ({ ...prev, error: t.playbackError }))} />}
    <div className="recording-panel__grid">
      <label>{t.trimStart}<input aria-label={t.trimStart} type="range" min={0} max={Math.max(0, trim.end - 0.05)} step={0.01}
        value={trim.start} onChange={(e) => { const at = Number(e.target.value); setTrim((prev) => ({ ...prev, start: at, touched: true })); setFeedback((prev) => prev.notice ? { ...prev, notice: "" } : prev); seek(at); }} /><output>{trim.start.toFixed(2)}</output></label>
      <label>{t.trimEnd}<input aria-label={t.trimEnd} type="range" min={Math.min(trim.duration, trim.start + 0.05)} max={trim.duration} step={0.01}
        value={trim.end} onChange={(e) => { const at = Number(e.target.value); setTrim((prev) => ({ ...prev, end: at, touched: true })); setFeedback((prev) => prev.notice ? { ...prev, notice: "" } : prev); seek(at); }} /><output>{trim.end.toFixed(2)}</output></label>
      <label>{t.gifWidth}<select value={width} onChange={(e) => { updateRecordingPreferences({ gifWidth: Number(e.target.value) as RecordingPreferences["gifWidth"] }); setFeedback((prev) => prev.notice ? { ...prev, notice: "" } : prev); }}>{RECORDING_GIF_WIDTHS.map((value) => <option key={value}>{value}</option>)}</select></label>
      <label>{t.gifFps}<select value={fps} onChange={(e) => { updateRecordingPreferences({ gifFps: Number(e.target.value) as RecordingPreferences["gifFps"] }); setFeedback((prev) => prev.notice ? { ...prev, notice: "" } : prev); }}>{RECORDING_GIF_FPS.map((value) => <option key={value}>{value}</option>)}</select></label>
    </div>
    <div className="recording-panel__actions">
      <button type="button" disabled={busy || !preview || invalidRange} onClick={() => void runCopy("mp4")}>{t.copyMp4}</button>
      <button type="button" disabled={busy || !preview || invalidRange} onClick={() => void runSave("mp4")}>{t.saveAs}</button>
      <button type="button" disabled={busy || !preview || invalidRange || overGifLimit} title={overGifLimit ? t.gifLimit : undefined} onClick={() => void runCopy("gif")}>{t.copyGif}</button>
      <button type="button" disabled={busy || !preview || invalidRange || overGifLimit} title={overGifLimit ? t.gifLimit : undefined} onClick={() => void runSave("gif")}>{t.exportGif}</button>
      <button type="button" disabled={busy || !preview || invalidRange || overGifLimit} title={overGifLimit ? t.apngLimit : undefined} onClick={() => void runCopy("apng")}>{t.copyApng}</button>
      <button type="button" disabled={busy || !preview || invalidRange || overGifLimit} title={overGifLimit ? t.apngLimit : undefined} onClick={() => void runSave("apng")}>{t.exportApng}</button>
      <button type="button" disabled={busy} onClick={() => { video.current?.pause(); discard(); }}>{t.discard}</button>
    </div>
    <div className="recording-panel__shelf-option">
      <label className="recording-panel__check">
        <input
          type="checkbox"
          checked={shelfEnabled && recordingCopyToShelf}
          disabled={!shelfEnabled || busy}
          onChange={(e) => updateScreenshotSettings({ recordingCopyToShelf: e.target.checked })}
        />
        <span>{t.copyToShelf}</span>
      </label>
      {!shelfEnabled && (
        <span className="recording-panel__shelf-hint">
          {t.shelfDisabledPrefix}
          <button type="button" className="recording-panel__link" onClick={() => openSettingsWindow("shelf")}>
            {t.shelfDisabledAction}
          </button>
          {t.shelfDisabledSuffix}
        </span>
      )}
    </div>
    {feedback.busy && <span className="recording-panel__status" role="status">{feedback.busy === "copy" ? t.copying : t.exporting}</span>}
    {!feedback.busy && feedback.notice && <span className="recording-panel__status" role="status">{feedback.notice}</span>}
    {feedback.error && <p className="recording-panel__error" role="alert">{feedback.error}</p>}
  </>;
}
