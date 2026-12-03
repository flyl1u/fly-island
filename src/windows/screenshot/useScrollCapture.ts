import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { ScreenRect } from "../../features/screenshot/api";
import type { Annotation } from "../../features/screenshot/annotations";
import { controlScroll, onScrollProgress, startScroll, type Progress, type ScrollAction } from "../../features/screenshot/scroll/api";
import { scaleAnnotations } from "../../features/screenshot/scroll/scaleAnnotations";

export function useScrollCapture(sessionId: RefObject<number | null>, physical: (rect: ScreenRect) => number[],
  scale: number, scaleY: number, onError: (message: string) => void, dismiss: () => void) {
  const [capturing, setCapturing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const phase = useRef<"idle" | "starting" | "live" | "finishing">("idle");
  const generation = useRef(0);
  const subscription = useRef<Promise<() => void> | null>(null);
  const reset = useCallback(() => {
    generation.current++;
    phase.current = "idle";
    setCapturing(false);
    setBusy(false);
    setProgress(null);
  }, []);

  useEffect(() => {
    let disposed = false;
    const listening = onScrollProgress((value) => {
      if (!disposed && phase.current !== "idle" && value.captureId === sessionId.current) {
        setProgress((current) => current && current.revision > value.revision ? current : value);
      }
    });
    subscription.current = listening;
    void listening.catch(() => {});
    return () => {
      disposed = true;
      subscription.current = null;
      void listening.then((off) => off(), () => {});
    };
  }, [sessionId]);

  const start = async (rect: ScreenRect, items: Annotation[]) => {
    const id = sessionId.current;
    if (phase.current !== "idle" || id === null) return;
    const token = ++generation.current;
    phase.current = "starting";
    setCapturing(true);
    setBusy(true);
    try {
      await subscription.current;
      if (generation.current !== token) return;
      const initial = await startScroll(id, physical(rect), scaleAnnotations(items, scale, scaleY));
      if (generation.current !== token || phase.current !== "starting") return;
      phase.current = "live";
      setProgress((current) => current && current.revision > initial.revision ? current : initial);
      setBusy(false);
    } catch (error) {
      if (generation.current !== token || phase.current !== "starting") return;
      reset();
      onError(String(error));
    }
  };

  const control = (action: ScrollAction) => {
    if (phase.current === "starting" && action === "cancel") { dismiss(); return; }
    const id = sessionId.current;
    if (phase.current !== "live" || id === null) return;
    const token = generation.current;
    phase.current = "finishing";
    setBusy(true);
    void controlScroll(id, action).catch((error) => {
      if (generation.current !== token) return;
      phase.current = "live";
      setBusy(false);
      onError(String(error));
    });
  };
  return { capturing, busy, progress, start, control, reset };
}
