import type { PluginManifest } from "./api";
import { externalPlacement } from "./placement.ts";

export const AUDIO_SETTING_KEYS = ["speaker-output", "headset-output"] as const;
export const AUDIO_ACTIONS = ["audio-outputs", "switch-speaker", "switch-headset"] as const;
export type PluginAudioSnapshot = { devices: { id: string; name: string }[]; currentId: string | null; error: string | null };

export function hasAudioOutputSettings(id: string, manifest: PluginManifest): boolean {
  return id === manifest.id && externalPlacement(id, manifest)?.audioOutputs === true
    && manifest.permissions.includes("system-devices")
    && AUDIO_SETTING_KEYS.every((key) => manifest.settings.some((setting) => setting.key === key && setting.type === "text"))
    && AUDIO_ACTIONS.every((id) => manifest.actions.some((action) => action.id === id));
}

/** Action results are untrusted, even when the catalog knows the plugin. */
export function parsePluginAudioSnapshot(value: unknown): PluginAudioSnapshot | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const text = (input: unknown, max: number): input is string => typeof input === "string" && input.length <= max && !input.includes("\0");
  if (!Array.isArray(record.devices) || record.devices.length > 128
    || !(record.currentId === null || text(record.currentId, 4096))
    || !(record.error === null || text(record.error, 100))) return null;
  const devices: PluginAudioSnapshot["devices"] = [];
  const ids = new Set<string>();
  for (const item of record.devices) {
    if (!item || typeof item !== "object") return null;
    const device = item as Record<string, unknown>;
    if (!text(device.id, 4096) || !device.id || ids.has(device.id) || !text(device.name, 512) || !device.name) return null;
    ids.add(device.id);
    devices.push({ id: device.id, name: device.name });
  }
  return { devices, currentId: record.currentId, error: record.error };
}
