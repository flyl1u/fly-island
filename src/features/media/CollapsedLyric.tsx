import { useRef, useState, type CSSProperties } from "react";
import type { MediaState } from "./api";
import { songOffsetKey, wordFill, type LyricLine, type LyricWord } from "./lyrics/lrc";
import { formatFallbackLyric } from "./lyrics/lyricClean";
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
  const loaded = useLyrics(mediaState, lyricsSettings, suppliedLines === undefined);
  const streaming = mediaState.smtcLyricTrackTitle !== undefined;
  const lines = streaming ? null : suppliedLines === undefined ? loaded.lines : suppliedLines;
  const [songOffsetMs] = useSongOffset(lines ? songOffsetKey(mediaState) : null);
  const offsetMs = lyricsSettings.lyricsOffsetMs + songOffsetMs;
  const { index, playing } = useLyricClock(lines, mediaState, offsetMs, active);
  const song = previewText ?? (streaming ? mediaState.title ?? "" : formatFallbackLyric(mediaState.title, mediaState.artist, false));
  const line = lines && index >= 0 ? lines[index] : null;
  const additional = lyricsSettings.collapsedAdditionalLyrics && line?.text ? line.translation?.trim() : "";
  const words = lyricsSettings.lyricWordFill === true && line?.text ? line.words : undefined;
  const marqueeEnabled = lyricsSettings.lyricMarquee === true;
  const lineKey = `${line?.text ? `line:${index}:${line.timeMs}:${line.text}` : `song:${song}`}:${marqueeEnabled}`;
  const lineDurationMs = line?.text ? lyricLineDurationMs(lines, index, mediaState.durationMs) : null;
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

  return (
    <span className={`collapsed-lyrics${additional ? " collapsed-lyrics--additional" : ""}`}>
      <span ref={containerRef} className={containerClass}>
        <span ref={trackRef} key={lineKey} className={trackClass} style={trackStyle} onAnimationEnd={marquee.onAnimationEnd}>
          {words ? <CollapsedSungWords
            key={`${index}:${mediaState.updatedAt}:${offsetMs}:${active}:${playing}`}
            words={words} mediaState={mediaState} offsetMs={offsetMs} playing={running}
          /> : line?.text || song}
        </span>
      </span>
      {additional && <CollapsedTranslation text={additional} lineKey={`${lineKey}:${additional}`}
        lineDurationMs={lineDurationMs} fontTrigger={fontTrigger} enabled={marqueeEnabled} running={running} />}
    </span>
  );
}
