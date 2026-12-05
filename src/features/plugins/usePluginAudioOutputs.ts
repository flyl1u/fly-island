import { useCallback, useEffect, useRef, useState } from "react";
import { runPluginAction } from "./api";
import { parsePluginAudioSnapshot, type PluginAudioSnapshot } from "./audioOutputs";

export function usePluginAudioOutputs(id: string, active: boolean, speaker: string, headset: string, publishedOutput?: string | null) {
  const [snapshot, setSnapshot] = useState<PluginAudioSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const generation = useRef(0);
  const request = useCallback(async (action = "audio-outputs") => {
    const current = ++generation.current;
    setBusy(true);
    setFailed(false);
    try {
      const next = parsePluginAudioSnapshot(await runPluginAction(id, action));
      if (current !== generation.current) return;
      setSnapshot(next);
      setFailed(!next || next.error !== null);
    } catch {
      if (current === generation.current) { setSnapshot(null); setFailed(true); }
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }, [id]);
  useEffect(() => {
    if (active) void request();
    else { setSnapshot(null); setBusy(false); setFailed(false); }
    return () => { generation.current += 1; };
  }, [active, speaker, headset, publishedOutput, request]);
  return { snapshot, busy, failed, request };
}
