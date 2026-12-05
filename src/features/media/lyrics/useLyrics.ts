import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import type { MediaState } from "../api";
import { getLyrics, listenAppleMusicTokenChanged } from "./api";
import { useNativePlugins } from "../../plugins";
import { parseLrc, trackKey, withTranslations, type LyricLine } from "./lrc";

export type LyricsSettings = { lyricsFolder: string; lyricsOnline: boolean; lyricsChinese?: boolean; lyricWordFill?: boolean; lyricTextColor?: string; lyricFilledColor?: string; lyricUnfilledColor?: string; lyricMarquee?: boolean; collapsedAdditionalLyrics?: boolean; lyricsAppleMusic?: boolean; lyricsLxEnabled?: boolean; lyricsLxPort?: number };

/** LX Music serves its own lyrics over a local open-api, so its player needs no online toggle. */
export function isLxMusicPlayer(sourceAppId: string | null | undefined): boolean {
  return /lx[-_]?music/i.test(sourceAppId ?? "")
    || (sourceAppId ?? "").toLowerCase().includes("cn.toside.music.desktop");
}

type Found = { lookup: string; lines: LyricLine[]; durationMs: number; expiresAt: number; lxVisit: number; failed?: boolean };
// The last few lookups' answers. The music page mounts again on every visit; without these its
// lyrics arrived a few frames in and re-laid the page out while the island was still resizing.
const recent = new Map<string, Found>();
// Completed LX lookups are shared only during the current visit, including online fallbacks.
const lxRecent = new Map<string, Found>();
const pending = new Map<string, Promise<Found>>();
const RECENT_LIMIT = 8;
const MISS_TTL_MS = 60_000;
let lxCacheTrack = "";
let lxCacheVisit = 0;

function remember(cache: Map<string, Found>, lookup: string, found: Found) {
  cache.delete(lookup);
  cache.set(lookup, found);
  if (cache.size > RECENT_LIMIT) cache.delete(cache.keys().next().value ?? lookup);
}

// Bumped when the held answers stop being valid; it is part of every lookup so the islands
// and the music page ask again instead of reading the old answer.
let generation = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const readGeneration = () => generation;

/**
 * Drops every answer held in memory. The Apple Music token changed, and an answer asked with
 * the old one (official lyrics, or none because there was no token) must not be shown again.
 */
export function forgetLyrics() {
  recent.clear();
  lxRecent.clear();
  pending.clear();
  generation += 1;
  listeners.forEach((listener) => listener());
}

// The token is saved from the settings window, so the native side tells this one (main).
function listenForTokenChanges() {
  let disposed = false;
  let stop: (() => void) | undefined;
  void listenAppleMusicTokenChanged(forgetLyrics)
    .then((unlisten) => { if (disposed) unlisten(); else stop = unlisten; })
    .catch((error: unknown) => console.error("Failed to listen for the Apple Music token", error));
  return () => { disposed = true; stop?.(); };
}

/**
 * Synced lyrics for the playing track; LX waits for local readiness before using online caches.
 * The native side caches online answers on disk. `lines` is null while looking, when nothing
 * is found, or with neither a folder nor online lyrics set. `notFound` is a terminal result.
 * `durationMs` is the song's length as the lyrics source lists it (0 when it does not).
 */
export function useLyrics(
  mediaState: MediaState,
  settings: LyricsSettings,
  enabled = true,
): { lines: LyricLine[] | null; notFound: boolean; durationMs: number } {
  const key = trackKey(mediaState);
  const folder = settings.lyricsFolder.trim();
  const [found, setFound] = useState<Found | null>(null);
  // Read when the track changes, not on every poll that moves the position.
  const { title, artist, album, durationMs, trackId, sourceApp: sourceAppId } = mediaState;
  const lxPlayer = settings.lyricsLxEnabled === true && isLxMusicPlayer(sourceAppId);
  const active = enabled && Boolean(key) && (folder !== "" || settings.lyricsOnline || settings.lyricsChinese === true || lxPlayer);
  const chinese = settings.lyricsChinese === true;
  const wordFill = settings.lyricWordFill === true;
  const appleMusic = useNativePlugins().appleMusicLyrics && settings.lyricsAppleMusic === true;
  const lxPort = settings.lyricsLxPort ?? 23330;
  const held = useSyncExternalStore(subscribe, readGeneration, () => 0);
  const lookup = [key, folder, settings.lyricsOnline, chinese, appleMusic, trackId, sourceAppId, wordFill, lxPlayer, lxPort, held].join("\u001f");

  useEffect(listenForTokenChanges, []);
  const lxCacheKey = lxPlayer ? [sourceAppId, lxPort, key, trackId].join("\u001f") : "";
  // Share prefetches only within this visit to the track. Late answers from an older visit expire.
  useLayoutEffect(() => {
    if (lxCacheTrack === lxCacheKey) return;
    lxCacheTrack = lxCacheKey;
    lxCacheVisit += 1;
    lxRecent.clear();
  }, [lxCacheKey]);

  useEffect(() => {
    if (!active || !key || !title) return;
    const queryTitle = title;
    const visit = lxCacheVisit;
    const cached = (lxPlayer ? lxRecent : recent).get(lookup);
    if (cached && cached.expiresAt > Date.now()) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let wake: (() => void) | undefined;
    const deadline = performance.now() + 4000;
    // LX publishes metadata before its lyrics finish loading. One deadline covers every check.
    async function read(lxFallback = false) {
      const ready = (lxPlayer && !lxFallback ? lxRecent : recent).get(lookup);
      if (ready && ready.expiresAt > Date.now()) return ready;
      const requestKey = `${lookup}\u001f${lxFallback}\u001f${lxPlayer ? visit : 0}`;
      let request = pending.get(requestKey);
      if (!request) {
        request = getLyrics({ title: queryTitle, artist: artist ?? "", album: album ?? "", durationMs, folder, online: settings.lyricsOnline, chinese, appleMusic, trackId: trackId ?? null, sourceAppId, wordFill, lxEnabled: lxPlayer, lxPort, lxFallback })
        .then((lyrics) => {
          const parsed = lyrics ? parseLrc(lyrics.lrc).filter((line, index, all) => line.text || index < all.length - 1) : [];
          const lines = withTranslations(parsed, lyrics?.translation ? parseLrc(lyrics.translation) : []);
          return { lookup, lines, durationMs: lyrics?.durationMs ?? 0, lxVisit: visit,
            expiresAt: lines.length ? Infinity : lxPlayer && !lxFallback ? 0 : Date.now() + MISS_TTL_MS };
        })
        .catch((error: unknown) => {
          if (!lxPlayer || lxFallback) console.error("Failed to look up lyrics", error);
          return { lookup, lines: [], durationMs: 0, lxVisit: visit, expiresAt: Date.now() + MISS_TTL_MS, failed: true };
        })
        .finally(() => { if (pending.get(requestKey) === request) pending.delete(requestKey); });
        pending.set(requestKey, request);
      }
      return request;
    }
    const wait = (delay: number) => new Promise<void>((resolve) => {
      wake = resolve;
      timer = setTimeout(resolve, delay);
    });
    const isCurrent = () => !cancelled && (!lxPlayer || visit === lxCacheVisit);
    const finish = (answer: Found, lxFallback = false) => {
      if (!isCurrent()) return;
      if (lxFallback) remember(recent, lookup, answer);
      const completed = { ...answer, lxVisit: visit, expiresAt: lxPlayer ? Infinity : answer.expiresAt };
      remember(lxPlayer ? lxRecent : recent, lookup, completed);
      setFound(completed);
    };
    void (async () => {
      for (;;) {
        if (!isCurrent()) return;
        if (lxPlayer && performance.now() >= deadline) break;
        const answer = lxPlayer ? await Promise.race([
          read(), wait(Math.max(0, deadline - performance.now())).then(() => null),
        ]) : await read();
        clearTimeout(timer);
        wake = undefined;
        if (!isCurrent()) return;
        if (lxPlayer && performance.now() >= deadline) break;
        if (answer && (answer.lines.length || !lxPlayer)) { finish(answer); return; }
        if (answer?.failed) break;
        await wait(Math.min(150, Math.max(0, deadline - performance.now())));
      }
      if (!isCurrent()) return;
      if (settings.lyricsOnline) finish(await read(true), true);
      else finish({ lookup, lines: [], durationMs: 0, expiresAt: Date.now() + MISS_TTL_MS, lxVisit: visit });
    })();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      wake?.();
    };
    // Duration/album refine the request, but late metadata must not restart the same lookup.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, key, folder, settings.lyricsOnline, chinese, appleMusic, trackId, sourceAppId, wordFill, lxPort, held, lxPlayer]);

  const current = (lxPlayer ? lxRecent : recent).get(lookup) ?? (found?.lookup === lookup ? found : null);
  if (!active || !current || (lxPlayer && (lxCacheTrack !== lxCacheKey || current.lxVisit !== lxCacheVisit))) return { lines: null, notFound: false, durationMs: 0 };
  return current.lines.length === 0
    ? { lines: null, notFound: true, durationMs: 0 }
    : { lines: current.lines, notFound: false, durationMs: current.durationMs };
}
