import { getCaptureConfig, readCaptureSound } from "./api";
import { previewAgentSound } from "../agent-status/sounds/player";
import { loadAgentSoundSettings } from "../agent-status/sounds/storage";

/** The capture notification sound: the agent-completion sound by default, a uploaded file, or off. */
export async function playCaptureSound() {
  const config = await getCaptureConfig().catch(() => null);
  const mode = config?.captureSound ?? "agent";
  if (mode === "off") return;
  if (mode === "custom") {
    const url = await readCaptureSound().catch(() => null);
    if (!url) return;
    const audio = new Audio(url); audio.volume = 0.8;
    void audio.play().catch(() => {});
    return;
  }
  const s = loadAgentSoundSettings();
  void previewAgentSound("complete", s.pack, s.volume);
}