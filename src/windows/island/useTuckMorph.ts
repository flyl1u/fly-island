import { useEffect, useState } from "react";
import type { TuckStyle } from "../../features/appearance/types";

// Longer than the 380ms closing spring (IslandTuckStyle.css), so the tuck-in class outlives its motion.
const TUCK_MORPH_MS = 400;
// Longer than the 560ms opening spring (IslandShell.css), so the class outlives the motion it carries.
const UNTUCK_MORPH_MS = 600;

/**
 * The classes that shape a line or hidden tuck (IslandTuckStyle.css). Leaving a tuck keeps
 * `island--untuck-<style>` on for the opening spring, and entering a tuck keeps
 * `island--tucking-<style>` on for the closing spring so shouldered islands can retract
 * smoothly before dropping their clip path once settled.
 */
export function useTuckMorph(isTucked: boolean, tuckStyle: TuckStyle): string {
  const [tucking, setTucking] = useState<TuckStyle | null>(null);
  const [untucking, setUntucking] = useState<TuckStyle | null>(null);
  const [previous, setPrevious] = useState({ isTucked, tuckStyle });
  if (previous.isTucked !== isTucked || previous.tuckStyle !== tuckStyle) {
    // Set during render, so the class arrives in the same frame the tuck class changes.
    setTucking(!previous.isTucked && isTucked && tuckStyle !== "edge" ? tuckStyle : null);
    setUntucking(previous.isTucked && !isTucked && previous.tuckStyle !== "edge" ? previous.tuckStyle : null);
    setPrevious({ isTucked, tuckStyle });
  }

  useEffect(() => {
    if (!tucking) return;
    const timer = window.setTimeout(() => setTucking(null), TUCK_MORPH_MS);
    return () => window.clearTimeout(timer);
  }, [tucking]);

  useEffect(() => {
    if (!untucking) return;
    const timer = window.setTimeout(() => setUntucking(null), UNTUCK_MORPH_MS);
    return () => window.clearTimeout(timer);
  }, [untucking]);

  if (isTucked) {
    return tucking ? `island--tuck-${tuckStyle} island--tucking-${tucking}` : `island--tuck-${tuckStyle}`;
  }
  return untucking ? `island--untuck-${untucking}` : "";
}
