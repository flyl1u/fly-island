import { invoke } from "@tauri-apps/api/core";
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

/** One icon a site (or an icon service) offers, with the pixels it really carries. */
export type SiteIconCandidate = {
  url: string;
  width: number;
  height: number;
  /** A real vector mark: sharp at any size, so its edge cannot be compared with a bitmap's. */
  vector: boolean;
  /** Ranking key from the Rust side: the true edge, or the vector threshold. */
  score: number;
};

function number(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function parseIcons(found: unknown): SiteIconCandidate[] {
  if (!Array.isArray(found)) return [];
  const icons: SiteIconCandidate[] = [];
  for (const item of found) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const url = raw.url;
    if (typeof url !== "string" || !/^https?:\/\//i.test(url)) continue;
    const width = number(raw.width);
    const height = number(raw.height);
    icons.push({
      url,
      width,
      height,
      vector: raw.vector === true,
      score: number(raw.score, Math.min(width, height)),
    });
  }
  return icons;
}

async function request(command: string, url: string): Promise<SiteIconCandidate[]> {
  try {
    return parseIcons(await invoke<unknown>(command, { url }));
  } catch {
    // Offline, blocked, or no Rust side: the caller still has the brand mark.
    return [];
  }
}

/**
 * Icons the site declares for itself (`<link rel="…icon">`, web app manifest, the usual
 * `/apple-touch-icon.png` paths, `/favicon.ico`) plus the keyless brand mark, each measured by the
 * Rust side. Fast enough to paint a tile; sharpest first.
 */
export function fetchSiteIcons(url: string): Promise<SiteIconCandidate[]> {
  return request("fetch_site_icons", url);
}

/**
 * The same page's mark from the high-resolution icon services. Their first answer can take several
 * seconds, so it is asked for separately and only used to upgrade a tile that is already painted.
 */
export function fetchSharpIcons(url: string): Promise<SiteIconCandidate[]> {
  return request("fetch_sharp_icons", url);
}
