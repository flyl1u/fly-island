import { useEffect, type RefObject } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { clamp } from "../../utils/number";
import { listenAudioSpectrum, setAudioSpectrumActive } from "./api";

const BARS = ".music-wave-button__bar";
const REST_SCALE = 0.18;
// Match the response of the low, middle and high bands without restarting a shared animation.
const RESPONSE = [
  { rise: 68, fall: 164 },
  { rise: 54, fall: 148 },
  { rise: 44, fall: 128 },
  { rise: 76, fall: 178 },
  { rise: 88, fall: 194 },
];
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
    const targets: Array<number | undefined> = [];
    const reset = () => {
      targets.length = 0;
      bars.forEach((bar) => {
        bar.style.removeProperty("--wave-scale");
        bar.style.removeProperty("--wave-duration");
      });
    };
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
      bars.forEach((bar, index) => {
        const band = clamp(spectrum[index] ?? 0, 0, 1);
        const scale = REST_SCALE + 1.72 * Math.pow(band, 0.58);
        const previous = targets[index];
        if (scale === previous || (previous !== undefined && scale > REST_SCALE && Math.abs(scale - previous) < 0.024)) return;
        targets[index] = scale;
        const response = RESPONSE[index];
        const duration = scale < (previous ?? REST_SCALE) ? response.fall : response.rise;
        bar.style.setProperty("--wave-duration", `${duration}ms`);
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
