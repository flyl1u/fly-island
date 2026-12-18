import { openUrl } from "@tauri-apps/plugin-opener";
import { normalizeQuickLinkUrl } from "./quickLinks.ts";

export type OpenQuickLinkResult = { ok: true } | { ok: false; reason: "invalid" | "failed" };

/** Hand the URL to the OS, which opens it in the user's default browser. */
export async function openQuickLink(url: string): Promise<OpenQuickLinkResult> {
  const target = normalizeQuickLinkUrl(url);
  if (!target) return { ok: false, reason: "invalid" };
  try {
    await openUrl(target);
    return { ok: true };
  } catch {
    return { ok: false, reason: "failed" };
  }
}
