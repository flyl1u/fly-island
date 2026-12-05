import { useRef, useState, type CSSProperties } from "react";
import type { MediaState } from "./api";
import { songOffsetKey, wordFill, type LyricLine, type LyricWord } from "./lyrics/lrc";
import { advanceSmtcLyricTracker, formatFallbackLyric, INITIAL_SMTC_LYRIC_TRACKER, stripTrailingTrackInfo } from "./lyrics/lyricClean";
import { lyricClockAt } from "./lyrics/lyricClock";
import { lyricLineDurationMs } from "./lyrics/lyricMarquee";
import { useLyricClock } from "./lyrics/useLyricClock";
import { useLyricMarquee } from "./lyrics/useLyricMarquee";
import { useLyrics, type LyricsSettings } from "./lyrics/useLyrics";
import { useSongOffset } from "./lyrics/useSongOffset";
import "./CollapsedLyric.css";

/** Snapshot the lyric clock on mount; CSS fills every frame without re-rendering the island. */
function CollapsedSungWords({ words, mediaState, offsetMs, playing }: {
  words: LyricWord[]; mediaState: MediaState; offsetMs: number; playing: boolean;
}) {
  const [start] = useState(() => lyricClockAt(null, mediaState, Date.now(), offsetMs).position);
  return words.map((word, index) => {
    const { delayMs, durationMs } = wordFill(word, start);
    const style = { animationDelay: `${delayMs}ms`, animationDuration: `${durationMs}ms`,
      animationPlayState: playing ? "running" : "paused" } as CSSProperties;
    return <span className="collapsed-lyric__word" key={index} style={style}>{word.text}</span>;
  });
}

/** A translation uses the same marquee planner, settings and CSS as the original line. */
function CollapsedTranslation({ text, lineKey, lineDurationMs, fontTrigger, enabled, running }: {
  text: string; lineKey: string; lineDurationMs: number | null;
  fontTrigger: string; enabled: boolean; running: boolean;
}) {
  const containerRef = useRef<HTMLSpanElement>(null);
  const trackRef = useRef<HTMLSpanElement>(null);
  const marquee = useLyricMarquee({ containerRef, trackRef, enabled, lineKey, lineDurationMs, fontTrigger });
  const style = marquee.plan ? ({
    "--lyric-scroll-x": `-${marquee.plan.distancePx}px`,
    "--lyric-scroll-delay": `${marquee.plan.startHoldMs}ms`,
    "--lyric-scroll-duration": `${marquee.plan.scrollMs}ms`,
    "--lyric-end-hold": `${marquee.plan.endHoldMs}ms`,
    animationPlayState: running ? "running" : "paused",
  } as CSSProperties) : undefined;
  return <span ref={containerRef} className={[
    "collapsed-lyric collapsed-lyric--additional",
    marquee.scrolling ? "collapsed-lyric--scrolling" : "",
    marquee.scrolling && !running ? "collapsed-lyric--paused" : "",
  ].filter(Boolean).join(" ")}>
    <span ref={trackRef} key={lineKey} className={[
      "collapsed-lyric__track",
      marquee.phase === "scroll" ? "collapsed-lyric__track--scrolling" : "",
      marquee.phase === "return" ? "collapsed-lyric__track--returning" : "",
    ].filter(Boolean).join(" ")} style={style} onAnimationEnd={marquee.onAnimationEnd}>{text}</span>
  </span>;
}

type CollapsedLyricsSettings = LyricsSettings & {
  lyricsOffsetMs: number;
  fontFamily?: string;
  localFontFamily?: string;
  islandFontPercent?: number;
};

/**
 * The line being sung, for the collapsed island; the song's title and artist when it has no
 * lyrics or between lines. It wakes on its own for each line, so only this leaf re-renders while a
 * song plays; the next line replaces the current one in place.
 * Keep prefetching while expanded; only the visible leaf drives the line-change clock.
 */
export function CollapsedLyric({
  mediaState,
  lyricsSettings,
  lines: suppliedLines,
  active,
  previewText,
}: {
  mediaState: MediaState;
  lyricsSettings: CollapsedLyricsSettings;
  lines?: LyricLine[] | null;
  active: boolean;
  previewText?: string;
}) {
  const containerRef = useRef<HTMLSpanElement>(null);
  const trackRef = useRef<HTMLSpanElement>(null);
  const smtcTrackerRef = useRef(INITIAL_SMTC_LYRIC_TRACKER);
  smtcTrackerRef.current = advanceSmtcLyricTracker(smtcTrackerRef.current, {
    sourceApp: mediaState.sourceApp,
    title: mediaState.title,
    artist: mediaState.artist,
    durationMs: mediaState.durationMs,
    positionMs: mediaState.positionMs,
    now: mediaState.updatedAt || Date.now(),
  });
  const smtcLyricStreaming = smtcTrackerRef.current.streaming;
  const loaded = useLyrics(mediaState, lyricsSettings, suppliedLines === undefined && !smtcLyricStreaming);
  const lines = suppliedLines === undefined ? loaded.lines : suppliedLines;
  const [songOffsetMs] = useSongOffset(lines ? songOffsetKey(mediaState) : null);
  const offsetMs = lyricsSettings.lyricsOffsetMs + songOffsetMs;
  const wordFillEnabled = lyricsSettings.lyricWordFill === true;
  const { index, playing } = useLyricClock(lines, mediaState, offsetMs, active, wordFillEnabled);
  const song = previewText ?? formatFallbackLyric(mediaState.title, mediaState.artist, smtcLyricStreaming);
  const line = lines && index >= 0 ? lines[index] : null;
  const lineText = line?.text ? stripTrailingTrackInfo(line.text, mediaState.title, mediaState.artist) : "";
  const additional = lyricsSettings.collapsedAdditionalLyrics && lineText
    ? stripTrailingTrackInfo(line?.translation?.trim() ?? "", mediaState.title, mediaState.artist)
    : "";
  const words = wordFillEnabled && lineText ? line?.words : undefined;
  const marqueeEnabled = lyricsSettings.lyricMarquee === true;
  const lineKey = `${lineText ? `line:${index}:${line?.timeMs ?? 0}:${lineText}` : `song:${song}`}:${marqueeEnabled}`;
  const lineDurationMs = lineText ? lyricLineDurationMs(lines, index, mediaState.durationMs) : null;
  const fontTrigger = `${lyricsSettings.fontFamily ?? ""}:${lyricsSettings.localFontFamily ?? ""}:${lyricsSettings.islandFontPercent ?? ""}`;
  const marquee = useLyricMarquee({ containerRef, trackRef, enabled: marqueeEnabled, lineKey, lineDurationMs, fontTrigger });
  const running = playing && active;
  const containerClass = [
    "collapsed-lyric",
    marquee.scrolling ? "collapsed-lyric--scrolling" : "",
    marquee.scrolling && !running ? "collapsed-lyric--paused" : "",
  ].filter(Boolean).join(" ");
  const trackClass = [
    "collapsed-lyric__track",
    marquee.phase === "scroll" ? "collapsed-lyric__track--scrolling" : "",
    marquee.phase === "return" ? "collapsed-lyric__track--returning" : "",
  ].filter(Boolean).join(" ");
  const trackStyle = marquee.plan ? ({
    "--lyric-scroll-x": `-${marquee.plan.distancePx}px`,
    "--lyric-scroll-delay": `${marquee.plan.startHoldMs}ms`,
    "--lyric-scroll-duration": `${marquee.plan.scrollMs}ms`,
    "--lyric-end-hold": `${marquee.plan.endHoldMs}ms`,
    animationPlayState: running ? "running" : "paused",
  } as CSSProperties) : undefined;

  const showPreviewSplit = Boolean(
    previewText && !words && !lineText
    && (lyricsSettings.lyricWordFill || lyricsSettings.lyricFilledColor || lyricsSettings.lyricUnfilledColor),
  );
  const splitAt = showPreviewSplit ? Math.ceil(song.length / 2) : 0;

  return (
    <span className={`collapsed-lyrics${additional ? " collapsed-lyrics--additional" : ""}`}>
      <span ref={containerRef} className={containerClass}>
        <span ref={trackRef} key={lineKey} className={trackClass} style={trackStyle} onAnimationEnd={marquee.onAnimationEnd}>
          {words ? <CollapsedSungWords
            key={`${index}:${mediaState.updatedAt}:${offsetMs}:${active}:${playing}`}
            words={words} mediaState={mediaState} offsetMs={offsetMs} playing={running}
          /> : showPreviewSplit ? (
            <>
              <span className="collapsed-lyric__preview-filled">{song.slice(0, splitAt)}</span>
              <span className="collapsed-lyric__preview-unfilled">{song.slice(splitAt)}</span>
            </>
          ) : lineText || song}
        </span>
      </span>
      {additional && <CollapsedTranslation text={additional} lineKey={`${lineKey}:${additional}`}
        lineDurationMs={lineDurationMs} fontTrigger={fontTrigger} enabled={marqueeEnabled} running={running} />}
    </span>
  );
}
