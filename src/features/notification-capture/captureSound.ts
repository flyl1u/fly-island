import { getCaptureConfig, readCaptureSound, type CaptureSoundMode } from "./api";
import { previewAgentSound } from "../agent-status/sounds/player";
import { loadAgentSoundSettings } from "../agent-status/sounds/storage";

const lastPlay = new Map<string, number>();

export async function playCaptureSound(appId?: string) {
  const key = (appId ?? "global").toLowerCase();
  const now = Date.now();
  if (now - (lastPlay.get(key) ?? 0) < 1500) return;
  lastPlay.set(key, now);
  const config = await getCaptureConfig().catch(() => null);
  if (!config?.enabled) return;
  const norm = (s: string) => /^(wechat|weixin)$/i.test(s) ? "wechat" : s.toLowerCase();
  const rule = appId ? config.apps.find((a) => norm(a.appId) === norm(appId)) : undefined;
  await previewCaptureSound(rule?.captureSound ?? config.captureSound);
}

/** Both playback paths use the same sound, including recovery from a missing custom file. */
export async function previewCaptureSound(mode: CaptureSoundMode) {
  if (mode === "off") return;
  if (mode === "custom") {
    try {
      const url = await readCaptureSound();
      if (url) {
        const audio = new Audio(url);
        audio.volume = 0.8;
        await audio.play();
        return;
      }
    } catch (error) {
      console.warn("Could not play the uploaded notification sound", error);
    }
  }
  const { pack, volume } = loadAgentSoundSettings();
  await previewAgentSound("complete", pack, volume);
}
/** Whether a message matches an enabled app's capture filter keywords (blocked words). */
export async function isCaptureBlocked(appId: string, title: string, body: string): Promise<boolean> {
  const cfg = await getCaptureConfig().catch(() => null);
  if (!cfg?.enabled) return false;
  const norm = (s: string) => /^(wechat|weixin)$/i.test(s) ? "wechat" : s.toLowerCase();
  const rule = cfg.apps.find((a) => a.capture && norm(a.appId) === norm(appId));
  if (!rule?.keywords?.length) return false;
  const text = `${title} ${body}`.toLowerCase();
  return rule.keywords.some((k) => k.trim() && text.includes(k.toLowerCase()));
}
