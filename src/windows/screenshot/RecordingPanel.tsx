import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Circle, Grip, Pause, Play, Square, X } from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useLocale } from "../../i18n";
import { recordingText } from "../../i18n/sections/settings/recording";
import { recordingDevices, type RecordingDevices, type RecordingOptions } from "../../features/screenshot/recording/api";
import { updateScreenshotSettings, useScreenshotSettings } from "../../features/screenshot/useScreenshotSettings";
import type { ScreenRect } from "../../features/screenshot/api";
import type { ScreenRecording } from "./useScreenRecording";
import { useToolbarDrag } from "./useToolbarDrag";
import { clampToViewport } from "./toolbarPlacement";
import { RecordingEditor } from "./RecordingEditor";
import "./RecordingPanel.css";

const SOUND = ["silent", "system", "microphone", "both"] as const;
const QUALITY = ["small", "standard", "high"] as const;

function timer(ms: number) {
  const total = Math.floor(ms / 1000);
  return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60]
    .map((value) => String(value).padStart(2, "0")).join(":");
}

type Props = { recording: ScreenRecording; rect: ScreenRect; pixels: number[]; close: () => void; draggingSelection: boolean };

export function RecordingPanel({ recording, rect, pixels, close, draggingSelection }: Props) {
  const t = recordingText(useLocale().locale);
  const { recordingFolder } = useScreenshotSettings();
  const [devices, setDevices] = useState<RecordingDevices>();
  const [issue, setIssue] = useState("");
  const [delay, setDelay] = useState(0);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [resultPath, setResultPath] = useState<string>();
  const [opts, setOpts] = useState<Omit<RecordingOptions, "rect">>({
    fps: 30, codec: "h264", audio: "silent", microphoneId: null, cursor: true, highlight: false,
    maxHeight: null, maxMinutes: null, folder: recordingFolder, quality: "standard",
  });
  const panelRef = useRef<HTMLElement>(null);
  const draft = useRef<{ panel: HTMLElement; options: RecordingOptions } | null>(null);
  const drag = useToolbarDrag();
  const { starting, compact, status, resize, start, control } = recording;
  const [viewport] = useState(() => ({ width: innerWidth, height: innerHeight }));
  const live = starting || status?.phase === "recording" || status?.phase === "paused" || status?.phase === "saving";
  const clipped = live || status != null;
  const [size, setSize] = useState({ width: 330, height: 412 });
  const width = Math.min(size.width, viewport.width - 16);
  const right = rect.x + rect.width;
  const defaultX = right + width + 12 <= viewport.width ? right + 12 : rect.x >= width + 12 ? rect.x - width - 12 : right - width - 10;
  const defaultY = rect.y;
  const x = clampToViewport(drag.position?.x ?? defaultX, width, viewport.width);
  const y = clampToViewport(drag.position?.y ?? defaultY, size.height, viewport.height);

  useEffect(() => {
    let active = true;
    void recordingDevices().then((value) => { if (active) setDevices(value); }).catch((error) => { if (active) setIssue(String(error)); });
    return () => { active = false; };
  }, []);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const observer = new ResizeObserver(() => {
      const { width, height } = panel.getBoundingClientRect();
      setSize((previous) => previous.width === width && previous.height === height ? previous : { width, height });
    });
    observer.observe(panel);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (!compact) return;
    const panel = panelRef.current;
    if (!panel) return;
    const frame = requestAnimationFrame(() => void resize(panel).catch((error) => setIssue(String(error))));
    return () => cancelAnimationFrame(frame);
  }, [compact, size, resize]);

  useEffect(() => {
    if (countdown === null) return;
    const task = window.setTimeout(() => {
      if (countdown > 1) setCountdown(countdown - 1);
      else {
        setCountdown(null);
        if (draft.current) void start(draft.current.panel, draft.current.options);
      }
    }, 1000);
    return () => window.clearTimeout(task);
  }, [countdown, start]);

  const patch = <K extends keyof typeof opts>(key: K, value: (typeof opts)[K]) =>
    setOpts((prev) => ({ ...prev, [key]: value }));
  const folder = (value: string | null) => { patch("folder", value); updateScreenshotSettings({ recordingFolder: value }); };
  const output = resultPath ?? status?.path;
  const mic = opts.audio === "microphone" || opts.audio === "both";
  const system = opts.audio === "system" || opts.audio === "both";
  const reveal = (path: string) => void revealItemInDir(path).catch((error) => setIssue(String(error)));
  return <section
    ref={panelRef} className="recording-panel" data-editor={editing || undefined} data-compact={compact || undefined} aria-label={t.name}
    style={{ left: compact ? 0 : x, top: compact ? 0 : y,
      "--recording-available-width": `${viewport.width - 16}px`,
      "--recording-available-height": `${viewport.height - 8}px`,
      "--recording-video-height": `${Math.round(viewport.height * 0.4)}px`,
    } as CSSProperties}
    onPointerDown={(event) => event.stopPropagation()} onPointerMove={(event) => event.stopPropagation()}
    onPointerUp={(event) => event.stopPropagation()} onWheel={(event) => event.stopPropagation()}
  >
    <header className="recording-panel__header" onPointerDown={(event) => {
      if (!compact) { drag.down(event); return; }
      if (event.button !== 0 || (event.target instanceof Element && event.target.closest("button"))) return;
      event.preventDefault();
      event.stopPropagation();
      void getCurrentWindow().startDragging().catch((error) => setIssue(String(error)));
    }} onPointerMove={drag.move}
      onPointerUp={drag.up} onPointerCancel={drag.up} onLostPointerCapture={drag.up}>
      <Grip size={16} />
      <strong>{t.name}</strong>
      <span className="recording-panel__dimensions">{pixels[2]} × {pixels[3]}</span>
      {!live && <button aria-label={t.close} title={t.close} onClick={() => { if (clipped) close(); else recording.back(); }}><X size={16} /></button>}
    </header>

    {!clipped && <div className="recording-panel__body">
      <span className="recording-panel__hint">{t.ready}</span>
      <div className="recording-panel__grid" aria-disabled={countdown !== null}>
        <label>{t.sound}<select disabled={countdown !== null} value={opts.audio} onChange={(e) => patch("audio", e.target.value as typeof opts.audio)}>
          {SOUND.map((value, i) => <option key={value} value={value}>{t.sounds[i]}</option>)}
        </select></label>
        {mic && <label>{t.mic}<select disabled={countdown !== null} value={opts.microphoneId ?? ""} onChange={(e) => patch("microphoneId", e.target.value || null)}>
          <option value="">{t.defaultMic}</option>
          {devices?.microphones.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select></label>}
        <label>{t.codec}<select disabled={countdown !== null} title={devices?.hevc ? undefined : t.hevcUnavailable}
          value={opts.codec} onChange={(e) => patch("codec", e.target.value as typeof opts.codec)}>
          <option value="h264">{t.h264}</option><option value="h265" disabled={!devices?.hevc}>{t.h265}</option>
        </select></label>
        <label>{t.fps}<select disabled={countdown !== null} value={opts.fps} onChange={(e) => patch("fps", Number(e.target.value) as typeof opts.fps)}>
          {[15, 30, 60].map((fps) => <option key={fps}>{fps}</option>)}
        </select></label>
        <label>{t.resolution}<select disabled={countdown !== null} value={opts.maxHeight ?? ""} onChange={(e) => patch("maxHeight", Number(e.target.value) || null)}>
          <option value="">{t.original}</option>{[720, 1080, 1440, 2160].filter((height) => height < pixels[3]).map((height) => <option key={height} value={height}>{height}p</option>)}
        </select></label>
        <label>{t.quality}<select disabled={countdown !== null} value={opts.quality} onChange={(e) => patch("quality", e.target.value as typeof opts.quality)}>
          {QUALITY.map((value, i) => <option key={value} value={value}>{t.qualities[i]}</option>)}
        </select></label>
        <label>{t.delay}<select disabled={countdown !== null} value={delay} onChange={(e) => setDelay(Number(e.target.value))}>
          <option value="0">0 {t.seconds}</option><option value="3">3 {t.seconds}</option>
        </select></label>
        <label>{t.limit}<select disabled={countdown !== null} value={opts.maxMinutes ?? ""} onChange={(e) => patch("maxMinutes", Number(e.target.value) || null)}>
          <option value="">{t.noLimit}</option>{[15, 30, 60, 120].map((value) => <option key={value} value={value}>{value} {t.minutes}</option>)}
        </select></label>
        <label className="recording-panel__check"><input type="checkbox" checked={opts.cursor} disabled={countdown !== null}
          onChange={(e) => patch("cursor", e.target.checked)} />{t.cursor}</label>
        <label className="recording-panel__check"><input type="checkbox" checked={opts.highlight} disabled={countdown !== null}
          onChange={(e) => patch("highlight", e.target.checked)} />{t.highlight}</label>
      </div>
      <div className="recording-panel__folder"><span title={opts.folder ?? devices?.folder}>{opts.folder ?? devices?.folder ?? t.useDefault}</span>
        <button disabled={countdown !== null} onClick={() => void open({ directory: true, title: t.folder,
          defaultPath: opts.folder ?? devices?.folder }).then((path) => { if (typeof path === "string") folder(path); })
          .catch((error) => setIssue(String(error)))}>{t.chooseFolder}</button>
        {opts.folder && <button disabled={countdown !== null} onClick={() => folder(null)} aria-label={t.useDefault} title={t.useDefault}><X size={14} /></button>}
      </div>
      <div className="recording-panel__actions">
        <button onClick={() => { if (countdown !== null) { draft.current = null; setCountdown(null); } else recording.back(); }}>{countdown !== null ? t.close : t.back}</button>
        <button className="recording-panel__primary" disabled={countdown !== null || draggingSelection || pixels[2] < 16 || pixels[3] < 16}
          onClick={() => {
            const panel = panelRef.current;
            if (!panel) return;
            const [x, y, width, height] = pixels;
            const options = { ...opts, rect: [x, y, x + width, y + height] };
            if (delay) { draft.current = { panel, options }; setCountdown(delay); }
            else void start(panel, options);
          }}><Circle size={15} fill="currentColor" />{countdown === null ? t.start : String(countdown)}</button>
      </div>
    </div>}

    {live && <div className="recording-panel__body">
      <strong className="recording-panel__timer" data-live={status?.phase === "recording" || undefined}>
        <span />{starting ? t.starting : status?.phase === "paused" ? t.paused : status?.phase === "saving" ? t.saving : t.recording}
        <time>{timer(status?.elapsedMs ?? 0)}</time>
      </strong>
      {system && <meter min="0" max="32768" value={status?.systemPeak ?? 0} aria-label={t.desktopLevel} />}
      {mic && <meter min="0" max="32768" value={status?.microphonePeak ?? 0} aria-label={t.micLevel} />}
      <div className="recording-panel__actions">
        {status?.phase === "recording" && <button onClick={() => void control("pause")}><Pause size={15} />{t.pause}</button>}
        {status?.phase === "paused" && <button onClick={() => void control("resume")}><Play size={15} />{t.resume}</button>}
        <button className="recording-panel__primary" disabled={status?.phase === "saving"} onClick={() => void control("stop")}><Square size={15} />{t.stop}</button>
      </div>
    </div>}

    {output && <div className="recording-panel__body">
      <span>{status?.reason === "disk" ? t.lowDisk : status?.reason === "time" ? t.timeLimit : t.saved}</span>
      {editing && recording.id !== undefined ? <RecordingEditor id={recording.id} t={t} elapsedMs={status?.elapsedMs}
        onExport={(path) => { setResultPath(path); reveal(path); }} /> : null}
      <div className="recording-panel__actions">
        <button onClick={() => reveal(output)}>{t.reveal}</button>
        {!editing && <button className="recording-panel__primary" onClick={() => setEditing(true)}><Play size={15} />{t.edit}</button>}
      </div>
    </div>}
    {status?.phase === "error" && <div className="recording-panel__body"><button onClick={() => void recording.retry()}>{t.settings}</button></div>}
    {recording.failure || issue ? <p className="recording-panel__error" role="alert">{recording.failure || issue}</p> : null}
  </section>;
}
