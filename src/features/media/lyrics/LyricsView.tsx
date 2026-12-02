import { useState, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "../../../i18n";
import type { MediaState } from "../api";
import { wordFill, type LyricLine, type LyricWord } from "./lrc";
import { useLyricClock } from "./useLyricClock";
import "./LyricsView.css";
import { hasTimeline } from "../trackClock";

/**
 * A line timed word by word: each word fills from dim to bright as it is sung. The timings are
 * taken once, when the line appears or the player reports a new position (the caller re-keys
 * it), and the browser runs them from there; pausing pauses them.
 */
function SungWords({ words, positionMs, playing }: { words: LyricWord[]; positionMs: number; playing: boolean }) {
  const [start] = useState(positionMs);
  return words.map((word, index) => {
    const { delayMs, durationMs } = wordFill(word, start);
    const style = {
      animationDelay: `${delayMs}ms`,
      animationDuration: `${durationMs}ms`,
      animationPlayState: playing ? "running" : "paused",
    } as CSSProperties;
    return <span className="lyrics-view__word" key={index} style={style}>{word.text}</span>;
  });
}

/**
 * Three lines of synced lyrics: the one being sung, large and bright, between
 * the one before and the one after. A line with a translation shows it under itself in place
 * of the next line. `offsetMs` moves the lyrics later (positive) or earlier.
 */
export function LyricsView({ lines, mediaState, offsetMs, onPosition, wordFillEnabled = true }: {
  lines: LyricLine[]; mediaState: MediaState; offsetMs: number; onPosition?: (ms: number) => void; wordFillEnabled?: boolean;
}) {
  const t = useTranslation();
  const { index, position, playing } = useLyricClock(lines, mediaState, offsetMs);
  const words = wordFillEnabled && index >= 0 ? lines[index].words : undefined;
  const text = (at: number) => (at >= 0 && at < lines.length ? lines[at].text : "");
  // Before the first line (the intro) and in breaks, a note holds the middle row, so the first
  // line waits below it rather than standing alone.
  const current = (index >= 0 && text(index)) || "♪";
  const row = (at: number, slot: number, content: ReactNode, kind = "side", offscreen = Math.abs(slot) > 1) => {
    const line = lines[at];
    const clickable = onPosition && line?.text;
    const key = `${at}:${kind === "translation"}`;
    const props = { className: `lyrics-view__line lyrics-view__line--${kind}${clickable ? " lyrics-view__line--clickable" : ""}`,
      style: { "--lyrics-slot": slot } as CSSProperties, "data-lyric-offscreen": offscreen || undefined };
    // 校准落在歌词时刻加偏移的位置，和当前歌词时钟保持同一坐标系。
    return clickable ? <button type="button" key={key} {...props} inert={offscreen}
      aria-label={(hasTimeline(mediaState) ? t.music.seekLine : t.music.calibrateLine)(line.text)}
      onClick={() => onPosition(Math.max(0, line.timeMs + offsetMs))}>{content}</button>
      : <span key={key} {...props} aria-hidden={offscreen || kind === "side" || undefined}>{content}</span>;
  };
  const translation = lines[index]?.translation;
  const previousTranslation = lines[index - 1]?.translation;

  return (
    <div className="lyrics-view" aria-label={t.music.lyricsLabel}>
      {row(index - 2, -2, text(index - 2))}
      {row(index - 1, -1, text(index - 1))}
      {previousTranslation && row(index - 1, 0, previousTranslation, "translation", true)}
      {row(index, 0, words ? <SungWords key={`${mediaState.updatedAt}:${offsetMs}`} words={words} positionMs={position} playing={playing} /> : current, "current")}
      {translation && row(index, 1, translation, "translation")}
      {row(index + 1, translation ? 2 : 1, text(index + 1))}
      {!translation && row(index + 2, 2, text(index + 2))}
    </div>
  );
}
