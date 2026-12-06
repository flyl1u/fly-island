import { useEffect, type RefObject } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { clamp } from "../../utils/number";
import { listenAudioSpectrum, setAudioSpectrumActive } from "./api";

const BARS = ".music-wave-button__bar";
const WEIGHTS = [1.04, 1.08, 1.16, 1.08, 1.0];
const SHARED_MOTION = 0.22;
let activation = Promise.resolve();

function activate(active: boolean) {
  // A rapid pause/resume must finish stopping the previous stream before starting it again.
  activation = activation.then(() => setAudioSpectrumActive(active)).catch((error) => {
    console.warn("Could not change audio spectrum capture", error);
  });
}

/** Native frames only update the five bars, leaving the collapsed layout and its React tree alone. */
export function useMusicSpectrum(button: RefObject<HTMLButtonElement | null>, enabled: boolean) {
  useEffect(() => {
    if (!enabled || !isTauri()) return;
    const bars = button.current?.querySelectorAll<HTMLElement>(BARS);
    if (!bars) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let listening = false;
    let running = false;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    const reset = () => bars.forEach((bar) => bar.style.removeProperty("--wave-scale"));
    const sync = () => {
      const active = listening && !document.hidden && !motion.matches;
      if (running === active) return;
      running = active;
      if (!active) reset();
      activate(active);
    };
    void listenAudioSpectrum((spectrum) => {
      if (!running || disposed) return;
      if (!spectrum) {
        reset();
        return;
      }
      // Let strong beats move the whole waveform while each bar mostly follows its own band.
      const peak = clamp(Math.max(...spectrum), 0, 1);
      const sharedLevel = Math.pow(peak, 0.85) * SHARED_MOTION;
      bars.forEach((bar, index) => {
        const level = clamp(spectrum[index] ?? 0, 0, 1);
        const motionLevel = Math.pow(level, 0.85) * (1 - SHARED_MOTION) + sharedLevel;
        const scale = 0.18 + motionLevel * WEIGHTS[index];
        bar.style.setProperty("--wave-scale", scale.toFixed(3));
      });
    }).then((dispose) => {
      if (disposed) { dispose(); return; }
      unlisten = dispose;
      listening = true;
      sync();
    }).catch((error) => console.warn("Could not listen for the audio spectrum", error));
    document.addEventListener("visibilitychange", sync);
    motion.addEventListener("change", sync);
    return () => {
      disposed = true;
      listening = false;
      sync();
      unlisten?.();
      document.removeEventListener("visibilitychange", sync);
      motion.removeEventListener("change", sync);
    };
  }, [button, enabled]);
}
