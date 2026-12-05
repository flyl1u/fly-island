import { useCallback, useEffect, useRef, useState } from "react";
import { runPluginAction } from "./api";
import { parsePluginAudioSnapshot, type PluginAudioSnapshot } from "./audioOutputs";

export function usePluginAudioOutputs(id: string, active: boolean, speaker: string, headset: string, publishedOutput?: string | null) {
  const [snapshot, setSnapshot] = useState<PluginAudioSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [operationError, setOperationError] = useState<string | null>(null);
  const generation = useRef(0);
  const inFlight = useRef<number | null>(null);
  const previousOutput = useRef(publishedOutput);
  const request = useCallback(async (action = "audio-outputs", background = false) => {
    if (!active || inFlight.current !== null) return;
    const current = ++generation.current;
    inFlight.current = current;
    setBusy(true);
    if (!background) { setOperationError(null); setFailed(false); }
    try {
      const next = parsePluginAudioSnapshot(await runPluginAction(id, action));
      if (current !== generation.current) return;
      setSnapshot(next);
      setFailed(!next || next.error !== null);
      if (action.startsWith("switch-")) setOperationError(next?.error ?? null);
    } catch {
      if (current === generation.current) { setSnapshot(null); setFailed(true); }
    } finally {
      if (inFlight.current === current) inFlight.current = null;
      if (current === generation.current) setBusy(false);
    }
  }, [id, active]);
  useEffect(() => {
    setOperationError(null);
    if (active) void request();
    else { setSnapshot(null); setBusy(false); setFailed(false); }
    return () => { generation.current += 1; inFlight.current = null; };
  }, [active, speaker, headset, request]);
  useEffect(() => {
    if (previousOutput.current === publishedOutput) return;
    previousOutput.current = publishedOutput;
    // A publish can precede the action reply. Never supersede that action or erase its failure.
    void request("audio-outputs", true);
  }, [publishedOutput, request]);
  return { snapshot, busy, failed: failed || operationError !== null, error: operationError ?? snapshot?.error ?? null, request };
}
