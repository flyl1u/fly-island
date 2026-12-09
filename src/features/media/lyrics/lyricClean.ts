import type { MediaState } from "../api";
import type { LyricLine } from "./lrc";

const SEPARATORS = [" - ", " — ", " – ", " · ", " / "] as const;
const SMTC_LYRIC_WINDOW_MS = 25_000;

function normalizeMeta(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function stripVersionSuffix(value: string): string {
  return normalizeMeta(value).replace(/\s*[([（【][^)\]）】]*(?:live|remaster|ver|version|mix|edit|instrumental|伴奏|纯音乐)[^)\]）】]*[)\]）】]\s*$/i, "").trim();
}

function matchesPart(part: string, title: string, artist: string): boolean {
  const normalized = normalizeMeta(part);
  if (!normalized) return false;
  if (title && (normalized === title || stripVersionSuffix(normalized) === title)) return true;
  if (artist) {
    if (normalized === artist) return true;
    // Artist fields from SMTC-lyrics plugins often combine "Song - Artist" or "Artist - Song".
    for (const sep of SEPARATORS) {
      if (artist.includes(sep)) {
        const pieces = artist.split(sep).map(normalizeMeta).filter(Boolean);
        if (pieces.includes(normalized)) return true;
      }
    }
  }
  return false;
}

/**
 * Strips trailing " - Artist", " - Title", " - Artist - Title", or " · Artist" suffixes appended
 * by some players or lyric sources to every lyric line, while keeping non-empty lyric text intact.
 */
export function stripTrailingTrackInfo(text: string, title: string | null, artist: string | null): string {
  const cleanTrack = stripVersionSuffix(title ?? "");
  const cleanArtist = normalizeMeta(artist ?? "");
  if (!cleanTrack && !cleanArtist) return text;

  let current = text.trimEnd();
  for (let pass = 0; pass < 2; pass += 1) {
    let next: string | null = null;
    for (const sep of SEPARATORS) {
      const at = current.lastIndexOf(sep);
      if (at <= 0) continue;
      const head = current.slice(0, at).trimEnd();
      const tail = current.slice(at + sep.length).trim();
      if (head && matchesPart(tail, cleanTrack, cleanArtist)) {
        next = head;
        break;
      }
    }
    if (next === null) break;
    current = next;
  }
  return current;
}

/** Remove suffixes from both displayed text and word spans, without changing any word time. */
export function cleanLyricLine(line: LyricLine, title: string | null, artist: string | null): LyricLine {
  const text = stripTrailingTrackInfo(line.text, title, artist);
  const translation = line.translation === undefined ? undefined : stripTrailingTrackInfo(line.translation, title, artist);
  if (text === line.text && translation === line.translation) return line;
  let words = line.words;
  if (words && text !== line.text) {
    const joined = words.map((word) => word.text).join("");
    let remaining = joined.length - joined.trimStart().length + text.length;
    words = joined.trimStart().startsWith(text) ? words.flatMap((word) => {
      const kept = word.text.slice(0, Math.max(0, remaining));
      remaining -= word.text.length;
      return kept ? [{ ...word, text: kept }] : [];
    }) : undefined;
  }
  return { ...line, text, translation, words };
}

export type SmtcLyricTracker = {
  sourceKey: string;
  trackTitle: string;
  lastTitle: string;
  lastChangedAt: number;
  lastDurationMs: number;
  lastPositionMs: number;
  rapidChanges: number;
  streaming: boolean;
};

export const INITIAL_SMTC_LYRIC_TRACKER: SmtcLyricTracker = {
  sourceKey: "",
  trackTitle: "",
  lastTitle: "",
  lastChangedAt: 0,
  lastDurationMs: 0,
  lastPositionMs: 0,
  rapidChanges: 0,
  streaming: false,
};

/**
 * Detects players that stream live lyric lines through SMTC Title while keeping Artist (or
 * "Song - Artist") fixed in SMTC Artist. When active, the island displays only the lyric line
 * without appending " · Artist" on every line.
 */
export function advanceSmtcLyricTracker(
  prev: SmtcLyricTracker,
  input: {
    sourceApp: string | null;
    activeSessionId?: string | null;
    trackId?: string | null;
    album?: string | null;
    title: string | null;
    artist: string | null;
    durationMs: number;
    positionMs: number;
    now: number;
  },
): SmtcLyricTracker {
  const title = (input.title ?? "").trim();
  const artist = (input.artist ?? "").trim();
  const sourceKey = [input.sourceApp, input.activeSessionId, input.trackId, input.album, artist].join("\u001f");
  const artistLooksCombined = SEPARATORS.some((sep) => artist.includes(sep));
  // With no explicit track id, a different duration or restart at the beginning of a song
  // by the same artist can also be a real track change, rather than another lyric line.
  const changedTrack = !input.trackId && prev.lastTitle !== title && (
    (prev.lastDurationMs > 0 && input.durationMs > 0 && prev.lastDurationMs !== input.durationMs)
    || (!artistLooksCombined && prev.lastPositionMs > 1_500 && input.positionMs <= 1_500)
  );

  if (!title || !artist) {
    return INITIAL_SMTC_LYRIC_TRACKER;
  }
  if (prev.sourceKey !== sourceKey || changedTrack) {
    return {
      sourceKey,
      trackTitle: input.title ?? title,
      lastTitle: title,
      lastChangedAt: input.now,
      lastDurationMs: input.durationMs,
      lastPositionMs: input.positionMs,
      rapidChanges: 0,
      streaming: false,
    };
  }
  if (prev.lastTitle === title) {
    return { ...prev, lastDurationMs: input.durationMs, lastPositionMs: input.positionMs };
  }

  const elapsed = input.now - prev.lastChangedAt;
  const sameContinuousTrack = input.durationMs > 0
    && prev.lastDurationMs === input.durationMs
    && prev.lastPositionMs > 0
    && input.positionMs >= prev.lastPositionMs
    && input.positionMs - prev.lastPositionMs < 30_000
    && input.positionMs > 1_500;
  const rapidChanges = elapsed >= 0 && elapsed <= SMTC_LYRIC_WINDOW_MS ? prev.rapidChanges + 1 : 0;
  const streaming = prev.streaming
    || sameContinuousTrack
    || (rapidChanges >= 1 && artistLooksCombined && input.durationMs === prev.lastDurationMs);

  return {
    sourceKey,
    trackTitle: streaming ? prev.trackTitle : input.title ?? title,
    lastTitle: title,
    lastChangedAt: input.now,
    lastDurationMs: input.durationMs,
    lastPositionMs: input.positionMs,
    rapidChanges,
    streaming,
  };
}

/** One detector per media reader, shared by prefetch, the expanded page and the collapsed leaf. */
export function createSmtcLyricReader() {
  let tracker = INITIAL_SMTC_LYRIC_TRACKER;
  return (state: MediaState, now = Date.now()): MediaState => {
    tracker = advanceSmtcLyricTracker(tracker, { ...state, now });
    if (!tracker.streaming) return state;
    return { ...state, title: formatFallbackLyric(state.title, state.artist, true), smtcLyricTrackTitle: tracker.trackTitle };
  };
}

/**
 * Fallback label on the collapsed island when synced LRC lines are absent:
 * - In SMTC-lyric streaming mode, show ONLY the lyric line from `title` (cleaned of any trailing
 *   artist/song metadata), never appending ` · Artist`.
 * - Otherwise, avoid duplicating `artist` if `title` already includes it.
 */
export function formatFallbackLyric(title: string | null, artist: string | null, smtcLyricStreaming: boolean): string {
  const cleanTitle = (title ?? "").trim();
  const cleanArtist = (artist ?? "").trim();
  if (!cleanTitle) return cleanArtist;
  if (smtcLyricStreaming) {
    return stripTrailingTrackInfo(cleanTitle, null, cleanArtist);
  }
  if (!cleanArtist) return cleanTitle;
  const lowerTitle = cleanTitle.toLowerCase();
  const lowerArtist = cleanArtist.toLowerCase();
  if (SEPARATORS.some((sep) => lowerTitle.endsWith(`${sep}${lowerArtist}`) || lowerTitle.startsWith(`${lowerArtist}${sep}`))) {
    return cleanTitle;
  }
  return `${cleanTitle} · ${cleanArtist}`;
}
