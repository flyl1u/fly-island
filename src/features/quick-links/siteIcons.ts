import { isTauri } from "@tauri-apps/api/core";
import { fetchSharpIcons, fetchSiteIcons, type SiteIconCandidate } from "./api.ts";
import { homepageOf } from "./logoLookup.ts";

/**
 * Icon lookup, following the MONKNOW new-tab extension: read the icons a site declares for itself
 * (its `<link rel="…icon">` tags, its web app manifest, the usual touch-icon paths, `/favicon.ico`)
 * through the Rust side, which can read pages the web view's CORS rules would block, and let the
 * high-resolution icon services upgrade the mark when the site only publishes a 16–32px favicon.
 *
 * Three pieces, in the order the tile experiences them:
 * - `siteIcons` — the site's own icons, measured, usually back within a second;
 * - `sharpSiteIcons` — the 128–256px services, which crawl on first use and are slow;
 * - `sharpestSiteIcon` / `watchSiteIcons` — the two merged, so a tile paints fast and sharpens later.
 */

/** A mark at least this large is sharp on a 48px tile even at 2× pixel density. */
export const SHARP_EDGE = 120;

export type { SiteIconCandidate };

const declared = new Map<string, Promise<SiteIconCandidate[]>>();
const sharp = new Map<string, Promise<SiteIconCandidate[]>>();
const best = new Map<string, Promise<SiteIconCandidate | null>>();

/**
 * How many lookups may run at once. Each one downloads a page and probes a dozen candidates on the
 * Rust side, so a page of twenty small favicons must not start twenty crawls at the same moment.
 */
const LOOKUPS_AT_ONCE = 2;
let running = 0;
const waiting: (() => void)[] = [];

function queued<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      running += 1;
      task()
        .then(resolve, reject)
        .finally(() => {
          running -= 1;
          waiting.shift()?.();
        });
    };
    if (running < LOOKUPS_AT_ONCE) start(); else waiting.push(start);
  });
}

function sharpestFirst(list: readonly SiteIconCandidate[]): SiteIconCandidate[] {
  return [...list].sort((left, right) => right.score - left.score || right.width - left.width);
}

/**
 * Icons the page declares for itself, sharpest first. Concurrent callers share one request, and a
 * browser build (no Rust side) resolves to an empty list.
 */
export function siteIcons(pageUrl: string): Promise<SiteIconCandidate[]> {
  const home = homepageOf(pageUrl);
  if (!home) return Promise.resolve([]);
  let pending = declared.get(home);
  if (!pending) {
    pending = queued(() => (isTauri() ? fetchSiteIcons(home) : Promise.resolve([]))).then(sharpestFirst);
    declared.set(home, pending);
  }
  return pending;
}

/** The larger marks kept by the icon services; empty in a browser build. */
export function sharpSiteIcons(pageUrl: string): Promise<SiteIconCandidate[]> {
  const home = homepageOf(pageUrl);
  if (!home) return Promise.resolve([]);
  let pending = sharp.get(home);
  if (!pending) {
    pending = queued(() => (isTauri() ? fetchSharpIcons(home) : Promise.resolve([]))).then(sharpestFirst);
    sharp.set(home, pending);
  }
  return pending;
}

/** The sharpest mark known for the page, after both lookups have answered. */
export function sharpestSiteIcon(pageUrl: string): Promise<SiteIconCandidate | null> {
  const home = homepageOf(pageUrl);
  if (!home) return Promise.resolve(null);
  let pending = best.get(home);
  if (!pending) {
    pending = siteIcons(home)
      .then(async (list) => sharpestFirst([...list, ...(await sharpSiteIcons(home))])[0] ?? null);
    best.set(home, pending);
  }
  return pending;
}

/**
 * Report the page's icons twice: the site's own as soon as they land, then the sharper set once the
 * icon services answer. Returns a stop function for components that unmount mid-lookup.
 */
export function watchSiteIcons(
  pageUrl: string, onChange: (icons: SiteIconCandidate[]) => void,
): () => void {
  let active = true;
  void siteIcons(pageUrl).then((list) => {
    if (!active) return;
    onChange(list);
    void sharpSiteIcons(pageUrl).then((extra) => {
      if (!active || extra.length === 0) return;
      const merged = sharpestFirst([...list, ...extra]);
      if (merged[0]?.url !== list[0]?.url) onChange(merged);
    });
  });
  return () => { active = false; };
}

/** Drop a cached lookup so re-opening the editor reads the live page again. */
export function forgetSiteIcons(pageUrl: string) {
  const home = homepageOf(pageUrl);
  if (!home) return;
  declared.delete(home);
  sharp.delete(home);
  best.delete(home);
}
