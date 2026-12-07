import { useCallback, useEffect, useRef, useState } from "react";
import { clipRecordingPanel, controlRecording, onRecordingStatus, resizeRecordingPanel, startRecording, type RecordingOptions, type RecordingStatus } from "../../features/screenshot/recording/api";
import type { ArmPayload } from "../../features/screenshot/api";

export function useScreenRecording() {
  const [intent, setIntent] = useState(false);
  const [armed, setArmed] = useState(false);
  const [starting, setStarting] = useState(false);
  const [compact, setCompact] = useState(false);
  const [status, setStatus] = useState<RecordingStatus | null>(null);
  const [failure, setFailure] = useState("");
  const target = useRef<ArmPayload | null>(null);

  const reset = useCallback((payload: ArmPayload | null = null) => {
    target.current = payload;
    setIntent(Boolean(payload?.recording));
    setArmed(Boolean(payload?.recording));
    setStarting(false);
    setCompact(false);
    setStatus(null);
    setFailure("");
  }, []);

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let alive = true;
    void onRecordingStatus((status) => {
      if (target.current?.id !== status.id) return;
      setStarting(false);
      setStatus(status);
      if (status.phase === "error") setFailure(status.reason ?? "");
    }).then((off) => { if (alive) unsubscribe = off; else off(); }).catch(() => {});
    return () => { alive = false; unsubscribe?.(); };
  }, []);

  const panelBounds = useCallback((element: HTMLElement) => {
    const payload = target.current;
    if (!payload) throw new Error("The capture session has ended.");
    const rect = element.getBoundingClientRect();
    const sx = payload.width / window.innerWidth, sy = payload.height / window.innerHeight;
    return [
      payload.x + Math.max(0, Math.floor(rect.left * sx)),
      payload.y + Math.max(0, Math.floor(rect.top * sy)),
      payload.x + Math.min(payload.width, Math.ceil(rect.right * sx)),
      payload.y + Math.min(payload.height, Math.ceil(rect.bottom * sy)),
    ];
  }, []);

  const resize = useCallback((panel: HTMLElement) => {
    const id = target.current?.id;
    const { width, height } = panel.getBoundingClientRect();
    if (id === undefined) return Promise.resolve();
    const scale = window.devicePixelRatio;
    return resizeRecordingPanel(id, [Math.ceil(width * scale), Math.ceil(height * scale)]);
  }, []);

  const start = useCallback(async (panel: HTMLElement, options: RecordingOptions, hideIsland = false) => {
    const id = target.current?.id;
    if (id === undefined) return;
    const bounds = panelBounds(panel);
    setStarting(true);
    setFailure("");
    try {
      await clipRecordingPanel(id, bounds, hideIsland);
      if (target.current?.id !== id) return;
      setCompact(true);
      await startRecording(id, options);
    } catch (error) {
      await clipRecordingPanel(id, null).catch(() => {});
      if (target.current?.id !== id) return;
      setStarting(false);
      setCompact(false);
      setFailure(String(error));
    }
  }, [panelBounds]);

  const control = async (action: "pause" | "resume" | "stop") => {
    const id = target.current?.id;
    if (id === undefined) return;
    setFailure("");
    await controlRecording(id, action).catch((error) => setFailure(String(error)));
  };

  const retry = async () => {
    const id = target.current?.id;
    if (id === undefined) return;
    try {
      await clipRecordingPanel(id, null);
      if (target.current?.id !== id) return;
      setCompact(false);
      setStatus(null);
      setFailure("");
    } catch (error) { setFailure(String(error)); }
  };
  const back = () => { setArmed(false); setIntent(false); setFailure(""); };
  return { intent, armed, setArmed, starting, compact, status, failure, resize, start, control, back, retry, reset, id: target.current?.id };
}

export type ScreenRecording = ReturnType<typeof useScreenRecording>;
