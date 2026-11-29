import { getCaptureConfig, readCaptureSound } from "./api";
import { previewAgentSound } from "../agent-status/sounds/player";
import { loadAgentSoundSettings } from "../agent-status/sounds/storage";

/** The capture notification sound: the agent-completion sound by default, a uploaded file, or off. */
const lastPlay = new Map<string, number>();

export async function playCaptureSound(appId?: string) {
  const key = (appId ?? "global").toLowerCase();
  const now = Date.now();
  if (now - (lastPlay.get(key) ?? 0) < 1500) return;
  lastPlay.set(key, now);
  const config = await getCaptureConfig().catch(() => null);
  const norm = (s: string) => /^(wechat|weixin)$/i.test(s) ? "wechat" : s.toLowerCase();
  const rule = appId ? config?.apps.find((a) => norm(a.appId) === norm(appId)) : undefined;
  const mode = rule?.captureSound ?? config?.captureSound ?? "agent";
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