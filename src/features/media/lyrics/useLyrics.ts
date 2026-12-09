import { useCallback, useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import type { MediaState } from "../api";
import { getLyrics, listenAppleMusicTokenChanged } from "./api";
import { useNativePlugins } from "../../plugins";
import { parseLrc, trackKey, withTranslations, type LyricLine } from "./lrc";
import { cleanLyricLine } from "./lyricClean";

export type LyricsSettings = { lyricsFolder: string; lyricsOnline: boolean; lyricsChinese?: boolean; lyricWordFill?: boolean; lyricMarquee?: boolean; collapsedAdditionalLyrics?: boolean; lyricsAppleMusic?: boolean; lyricsLxEnabled?: boolean; lyricsLxPort?: number };

/** LX Music serves its own lyrics over a local open-api, so its player needs no online toggle. */
export function isLxMusicPlayer(sourceAppId: string | null | undefined): boolean {
  return /lx[-_]?music/i.test(sourceAppId ?? "")
    || (sourceAppId ?? "").toLowerCase().includes("cn.toside.music.desktop");
}

type Found = {
  lookup: string;
  lines: LyricLine[];
  durationMs: number;
  queriedDurationMs: number;
  expiresAt: number;
  lxVisit: number;
  failed?: boolean;
  /** True after transient failures exhaust automatic retries and await user retry. */
  exhausted?: boolean;
};

type ActiveRunner = {
  lookup: string;
  count: number;
  cancel: () => void;
};

// The last few lookups' answers. The music page mounts again on every visit; without these its
// lyrics arrived a few frames in and re-laid the page out while the island was still resizing.
const recent = new Map<string, Found>();
// Completed LX lookups are shared only during the current visit, including online fallbacks.
const lxRecent = new Map<string, Found>();
// Transient failures for active lookups; cleared once no mounted instance watches the lookup.
const failures = new Map<string, Found>();
const retryTokens = new Map<string, number>();
const pending = new Map<string, Promise<Found>>();
const activeRunners = new Map<string, ActiveRunner>();
const RECENT_LIMIT = 8;
const MISS_TTL_MS = 60_000;
const DURATION_REQUERY_THRESHOLD_MS = 3_000;
const DEFAULT_RETRY_DELAYS_MS: readonly number[] = [3_000, 10_000, 25_000];
let retryDelaysMs: readonly number[] = DEFAULT_RETRY_DELAYS_MS;
let nextRetryToken = 1;
let lxCacheTrack = "";
let lxCacheVisit = 0;

function bumpRetryToken(lookup: string) {
  retryTokens.delete(lookup);
  retryTokens.set(lookup, nextRetryToken++);
  if (retryTokens.size > RECENT_LIMIT * 4) {
    retryTokens.delete(retryTokens.keys().next().value ?? lookup);
  }
}

/** Overrides automatic retry delays in browser regression tests; omit to restore defaults. */
export function setLyricsRetryDelaysForTest(delays: readonly number[] = DEFAULT_RETRY_DELAYS_MS) {
  retryDelaysMs = delays;
}

function remember(cache: Map<string, Found>, lookup: string, found: Found) {
  cache.delete(lookup);
  cache.set(lookup, found);
  if (cache.size > RECENT_LIMIT) cache.delete(cache.keys().next().value ?? lookup);
}

function readValid(cache: Map<string, Found>, lookup: string): Found | null {
  const entry = cache.get(lookup);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    cache.delete(lookup);
    return null;
  }
  return entry;
}

function durationChangedSignificantly(queriedDurationMs: number, nextDurationMs: number): boolean {
  if (nextDurationMs <= 0) return false;
  if (queriedDurationMs <= 0) return true;
  return Math.abs(nextDurationMs - queriedDurationMs) > DURATION_REQUERY_THRESHOLD_MS;
}

function hasAnyRunnerForLookup(lookup: string): boolean {
  for (const runner of activeRunners.values()) {
    if (runner.lookup === lookup) return true;
  }
  return false;
}

// `generation` bumps only when cached answers become invalid (e.g. Apple Music token change);
// `revision` bumps on every store update so all mounted `useLyrics` instances stay in sync.
let generation = 0;
let revision = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const readRevision = () => revision;
function notify() {
  revision += 1;
  listeners.forEach((listener) => listener());
}

/**
 * Drops every answer held in memory. The Apple Music token changed, and an answer asked with
 * the old one (official lyrics, or none because there was no token) must not be shown again.
 */
export function forgetLyrics() {
  activeRunners.forEach((runner) => runner.cancel());
  activeRunners.clear();
  recent.clear();
  lxRecent.clear();
  failures.clear();
  retryTokens.clear();
  pending.clear();
  generation += 1;
  notify();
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

type RunnerParams = {
  lookup: string;
  runnerKey: string;
  retryToken: number;
  visit: number;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  folder: string;
  online: boolean;
  chinese: boolean;
  appleMusic: boolean;
  trackId: string | null;
  sourceAppId: string | null;
  wordFill: boolean;
  lxPlayer: boolean;
  lxPort: number;
};

function startRunner(params: RunnerParams): ActiveRunner {
  const { lookup, retryToken, visit, title, artist, album, durationMs, folder, online, chinese, appleMusic, trackId, sourceAppId, wordFill, lxPlayer, lxPort } = params;
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let wake: (() => void) | undefined;
  const deadline = performance.now() + 4000;
  const durationBucket = durationMs > 0 ? Math.round(durationMs / 2000) : 0;

  // LX publishes metadata before its lyrics finish loading. One deadline covers every check.
  async function read(lxFallback = false, attempt = 0) {
    const ready = readValid(lxPlayer && !lxFallback ? lxRecent : recent, lookup);
    if (ready) return ready;
    const requestKey = `${lookup}\u001f${lxFallback}\u001f${lxPlayer ? visit : 0}\u001f${lxPlayer && !lxFallback ? 0 : durationBucket}\u001f${retryToken}\u001f${attempt}`;
    let request = pending.get(requestKey);
    if (!request) {
      request = getLyrics({ title, artist, album, durationMs, folder, online, chinese, appleMusic, trackId, sourceAppId, wordFill, lxEnabled: lxPlayer, lxPort, lxFallback })
        .then((lyrics) => {
          const parsed = lyrics ? parseLrc(lyrics.lrc).filter((line, index, all) => line.text || index < all.length - 1) : [];
          const lines = withTranslations(parsed, lyrics?.translation ? parseLrc(lyrics.translation) : [])
            .map((line) => cleanLyricLine(line, title, artist));
          return {
            lookup,
            lines,
            durationMs: lyrics?.durationMs ?? 0,
            queriedDurationMs: durationMs,
            lxVisit: visit,
            expiresAt: lines.length ? Infinity : lxPlayer && !lxFallback ? 0 : Date.now() + MISS_TTL_MS,
          };
        })
        .catch((error: unknown) => {
          if (!lxPlayer || lxFallback) console.error("Failed to look up lyrics", error);
          return {
            lookup,
            lines: [],
            durationMs: 0,
            queriedDurationMs: durationMs,
            lxVisit: visit,
            expiresAt: 0,
            failed: true,
          };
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
    failures.delete(lookup);
    if (lxFallback) remember(recent, lookup, answer);
    const completed = { ...answer, lxVisit: visit, expiresAt: lxPlayer ? Infinity : answer.expiresAt };
    remember(lxPlayer ? lxRecent : recent, lookup, completed);
    notify();
  };

  async function runOnlineWithRetry(lxFallback: boolean) {
    for (let attempt = 0; ; attempt += 1) {
      if (!isCurrent()) return;
      const answer = await read(lxFallback, attempt);
      if (!isCurrent()) return;
      if (!answer.failed) {
        finish(answer, lxFallback);
        return;
      }
      if (attempt >= retryDelaysMs.length) {
        failures.set(lookup, { ...answer, lxVisit: visit, exhausted: true });
        notify();
        return;
      }
      failures.set(lookup, { ...answer, lxVisit: visit, exhausted: false });
      notify();
      await wait(retryDelaysMs[attempt]);
      clearTimeout(timer);
      wake = undefined;
    }
  }

  void (async () => {
    if (!lxPlayer) {
      await runOnlineWithRetry(false);
      return;
    }
    for (;;) {
      if (!isCurrent()) return;
      if (performance.now() >= deadline) break;
      const answer = await Promise.race([
        read(false, 0),
        wait(Math.max(0, deadline - performance.now())).then(() => null),
      ]);
      clearTimeout(timer);
      wake = undefined;
      if (!isCurrent()) return;
      if (performance.now() >= deadline) break;
      if (answer && answer.lines.length) { finish(answer); return; }
      if (answer?.failed) break;
      await wait(Math.min(150, Math.max(0, deadline - performance.now())));
    }
    if (!isCurrent()) return;
    if (online) await runOnlineWithRetry(true);
    else finish({ lookup, lines: [], durationMs: 0, queriedDurationMs: durationMs, expiresAt: Date.now() + MISS_TTL_MS, lxVisit: visit });
  })();

  return {
    lookup,
    count: 1,
    cancel: () => {
      cancelled = true;
      clearTimeout(timer);
      wake?.();
    },
  };
}

/**
 * Synced lyrics for the playing track; LX waits for local readiness before using online caches.
 * The native side caches online answers on disk. `lines` is null while looking, when nothing
 * is found, or with neither a folder nor online lyrics set. `notFound` is an authoritative empty
 * result; `failed` is true after transient errors exhaust automatic retries.
 * `durationMs` is the song's length as the lyrics source lists it (0 when it does not).
 */
export function useLyrics(
  mediaState: MediaState,
  settings: LyricsSettings,
  enabled = true,
): { lines: LyricLine[] | null; notFound: boolean; failed: boolean; durationMs: number; retry: () => void } {
  const key = trackKey(mediaState);
  const folder = settings.lyricsFolder.trim();
  // Read when the track changes, not on every poll that moves the position.
  const { title, artist, album, durationMs, trackId, sourceApp: sourceAppId } = mediaState;
  const lxPlayer = settings.lyricsLxEnabled === true && isLxMusicPlayer(sourceAppId);
  const active = enabled && !mediaState.smtcLyricTrackTitle && Boolean(key) && (folder !== "" || settings.lyricsOnline || settings.lyricsChinese === true || lxPlayer);
  const chinese = settings.lyricsChinese === true;
  const wordFill = settings.lyricWordFill === true;
  const appleMusic = useNativePlugins().appleMusicLyrics && settings.lyricsAppleMusic === true;
  const lxPort = settings.lyricsLxPort ?? 23330;
  useSyncExternalStore(subscribe, readRevision, () => 0);
  const held = generation;
  const lookup = [key, folder, settings.lyricsOnline, chinese, appleMusic, trackId, sourceAppId, wordFill, lxPlayer, lxPort, held].join("\u001f");
  const retryToken = retryTokens.get(lookup) ?? 0;

  useEffect(listenForTokenChanges, []);
  const lxCacheKey = lxPlayer ? [sourceAppId, lxPort, key, trackId].join("\u001f") : "";
  // Share prefetches only within this visit to the track. Late answers from an older visit expire.
  useLayoutEffect(() => {
    if (lxCacheTrack === lxCacheKey) return;
    lxCacheTrack = lxCacheKey;
    lxCacheVisit += 1;
    lxRecent.clear();
  }, [lxCacheKey]);

  const current = lxPlayer
    ? (readValid(lxRecent, lookup) ?? failures.get(lookup) ?? null)
    : (readValid(recent, lookup) ?? failures.get(lookup) ?? null);
  const missingQueriedDuration = !lxPlayer && current && current.lines.length === 0 ? current.queriedDurationMs : -1;

  // When no lyrics were found yet and SMTC later delivers or corrects the track's real length,
  // re-query once with the updated duration. Never re-query after lyrics were already found.
  useEffect(() => {
    if (!active || lxPlayer || missingQueriedDuration < 0) return;
    if (!durationChangedSignificantly(missingQueriedDuration, durationMs)) return;
    recent.delete(lookup);
    failures.delete(lookup);
    bumpRetryToken(lookup);
    notify();
  }, [active, lxPlayer, lookup, durationMs, missingQueriedDuration]);

  useEffect(() => {
    if (!active || !key || !title) return;
    if (readValid(lxPlayer ? lxRecent : recent, lookup)) return;
    const visit = lxCacheVisit;
    const runnerKey = `${lookup}\u001f${retryToken}\u001f${lxPlayer ? visit : 0}`;
    const existing = activeRunners.get(runnerKey);
    if (existing) {
      existing.count += 1;
    } else if (failures.get(lookup)?.exhausted && (!lxPlayer || failures.get(lookup)?.lxVisit === visit)) {
      activeRunners.set(runnerKey, { lookup, count: 1, cancel: () => {} });
    } else {
      activeRunners.set(runnerKey, startRunner({
        lookup,
        runnerKey,
        retryToken,
        visit,
        title,
        artist: artist ?? "",
        album: album ?? "",
        durationMs,
        folder,
        online: settings.lyricsOnline,
        chinese,
        appleMusic,
        trackId: trackId ?? null,
        sourceAppId,
        wordFill,
        lxPlayer,
        lxPort,
      }));
    }
    return () => {
      const runner = activeRunners.get(runnerKey);
      if (!runner) return;
      runner.count -= 1;
      if (runner.count <= 0) {
        activeRunners.delete(runnerKey);
        runner.cancel();
        if (!hasAnyRunnerForLookup(lookup)) {
          failures.delete(lookup);
        }
      }
    };
    // Duration/album refine the request; late duration changes only trigger via the miss effect above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, key, folder, settings.lyricsOnline, chinese, appleMusic, trackId, sourceAppId, wordFill, lxPort, held, lxPlayer, retryToken]);

  const retry = useCallback(() => {
    if (!active || !key || !title) return;
    recent.delete(lookup);
    lxRecent.delete(lookup);
    failures.delete(lookup);
    bumpRetryToken(lookup);
    notify();
  }, [active, key, title, lookup]);

  if (!active || !current || (lxPlayer && (lxCacheTrack !== lxCacheKey || current.lxVisit !== lxCacheVisit))) {
    return { lines: null, notFound: false, failed: false, durationMs: 0, retry };
  }
  if (current.failed) {
    return { lines: null, notFound: false, failed: current.exhausted === true, durationMs: 0, retry };
  }
  return current.lines.length === 0
    ? { lines: null, notFound: true, failed: false, durationMs: 0, retry }
    : { lines: current.lines, notFound: false, failed: false, durationMs: current.durationMs, retry };
}
