import { useState, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "../../../i18n";
import type { MediaState } from "../api";
import { trackKey, wordFill, type LyricLine, type LyricWord } from "./lrc";
import { lyricRows, type LyricRow } from "./lyricRows";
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
 * Synced lyrics: the line being sung, large and bright, between the ones before and after.
 * `centered` (the classic page) shows three centred lines; `list` (the vinyl page) shows five
 * centred lines that fade towards the edges. A line with a translation shows it under itself
 * in place of the next line. `offsetMs` moves the lyrics later (positive) or earlier.
 */
export function LyricsView({ lines, mediaState, offsetMs, onPosition, wordFillEnabled = true, variant = "centered", active = true }: {
  lines: LyricLine[]; mediaState: MediaState; offsetMs: number; onPosition?: (ms: number) => void; wordFillEnabled?: boolean;
  variant?: "centered" | "list"; active?: boolean;
}) {
  const t = useTranslation();
  const { index, position, playing } = useLyricClock(lines, mediaState, offsetMs, active, wordFillEnabled);
  const songKey = trackKey(mediaState) ?? "";
  // Bump the row key prefix on track changes or jumps of 2+ lines so rows mount directly
  // at their new slots instead of flying across the view.
  const [motion, setMotion] = useState(() => ({ lines, songKey, index, epoch: 0, fadeCurrent: false }));
  let { epoch, fadeCurrent } = motion;
  if (motion.lines !== lines || motion.songKey !== songKey) {
    epoch = motion.epoch + 1;
    fadeCurrent = false;
    setMotion({ lines, songKey, index, epoch, fadeCurrent });
  } else if (motion.index !== index) {
    const jumped = Math.abs(index - motion.index) >= 2;
    epoch = jumped ? motion.epoch + 1 : motion.epoch;
    fadeCurrent = jumped;
    setMotion({ lines, songKey, index, epoch, fadeCurrent });
  }

  const words = wordFillEnabled && index >= 0 ? lines[index].words : undefined;
  const text = (at: number) => (at >= 0 && at < lines.length ? lines[at].text : "");
  // Before the first line (the intro) and in breaks, a note holds the middle row, so the first
  // line waits below it rather than standing alone.
  const current = (index >= 0 && text(index)) || "♪";
  const row = ({ at, slot, kind, offscreen }: LyricRow, content: ReactNode) => {
    const line = lines[at];
    const clickable = onPosition && line?.text;
    const key = `${epoch}:${at}:${kind === "translation"}`;
    const jumpIn = fadeCurrent && kind === "current" ? " lyrics-view__line--jump-in" : "";
    const far = Math.abs(slot) >= 2 ? " lyrics-view__line--far" : "";
    const props = {
      className: `lyrics-view__line lyrics-view__line--${kind}${far}${jumpIn}${clickable ? " lyrics-view__line--clickable" : ""}`,
      style: { "--lyrics-slot": slot } as CSSProperties,
      "data-lyric-offscreen": offscreen || undefined,
    };
    // 校准落在歌词时刻加偏移的位置，和当前歌词时钟保持同一坐标系。
    return clickable ? <button type="button" key={key} {...props} inert={offscreen}
      aria-label={(hasTimeline(mediaState) ? t.music.seekLine : t.music.calibrateLine)(line.text)}
      onClick={() => onPosition(Math.max(0, line.timeMs + offsetMs))}>{content}</button>
      : <span key={key} {...props} aria-hidden={offscreen || kind === "side" || undefined}>{content}</span>;
  };
  const content = ({ at, kind }: LyricRow): ReactNode => {
    if (kind === "translation") return lines[at]?.translation ?? "";
    if (kind === "side") return text(at);
    return words ? <SungWords key={`${mediaState.updatedAt}:${offsetMs}:${active}`} words={words} positionMs={position} playing={playing && active} /> : current;
  };

  return (
    <div className={`lyrics-view lyrics-view--${variant}`} aria-label={t.music.lyricsLabel}>
      {lyricRows(lines, index, variant === "list" ? 3 : 2).map((entry) => row(entry, content(entry)))}
    </div>
  );
}
