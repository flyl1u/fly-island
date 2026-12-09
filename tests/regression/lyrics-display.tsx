import "../../src/styles/tokens.css";
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nProvider } from "../../src/i18n";
import type { MediaState } from "../../src/features/media/api";
import { DEFAULT_MEDIA_STATE } from "../../src/features/media/mediaState";
import { MusicPlayerPanel } from "../../src/features/media/MusicPlayerPanel";
import { CollapsedLyric } from "../../src/features/media/CollapsedLyric";
import { useLyrics } from "../../src/features/media/lyrics/useLyrics";
import { createSmtcLyricReader } from "../../src/features/media/lyrics/lyricClean";

Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: true });
const view = new URLSearchParams(location.search).get("view");
const trackTitle = "微光";
const artist = "林歌";
const text = ["夜雨轻轻落下", "街灯映出归路", "你是远方的微光", "穿过安静的海", "等天边慢慢亮起来"];
const suffix = view === "clarity" ? "" : ` - ${artist} - ${trackTitle}`;
const lrc = text.map((line, i) => `[00:${String(1 + i * 4).padStart(2, "0")}.00]${line}${suffix}`).join("\n");
const settings = { lyricsFolder: "", lyricsOnline: true, lyricsOffsetMs: 0 };
const state: MediaState = {
  ...DEFAULT_MEDIA_STATE, available: true, title: trackTitle, artist, album: "", canSeek: true,
  playbackStatus: "paused", positionMs: 10_000, durationMs: 180_000, hasTimeline: true, updatedAt: Date.now(),
};
const queries: string[] = [];
mockIPC((command, payload) => {
  if (command === "get_lyrics") {
    const title = (payload as { query: { title: string } }).query.title;
    queries.push(title);
    return title === trackTitle ? { source: "local", lrc, durationMs: state.durationMs } : null;
  }
  if (command === "get_media_diagnostics") return { players: [] };
  if (command === "plugin:event|listen") return 1;
  return null;
});

function Fixture({ mediaState }: { mediaState: MediaState }) {
  const { lines } = useLyrics(mediaState, settings);
  const player = (pageStyle: "classic" | "vinyl") => <MusicPlayerPanel mediaState={mediaState} lyricsSettings={settings} pageStyle={pageStyle}
    isTrackChanging={false} commandError={null} onOpenSettings={() => {}} onPlayPause={() => {}} onNext={() => {}} onPrevious={() => {}} onSeek={() => {}} />;
  return <I18nProvider>
    <div className="test-collapsed"><CollapsedLyric mediaState={mediaState} lyricsSettings={settings} lines={lines} active /></div>
    <div className="test-player">{player("classic")}</div>
    <div className="test-player test-player--vinyl">{player("vinyl")}</div>
  </I18nProvider>;
}

const root = createRoot(document.getElementById("fixture")!);
async function render(mediaState: MediaState) {
  await act(async () => root.render(<StrictMode><Fixture mediaState={mediaState} /></StrictMode>));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 80)); });
}
await render(state);
const results = document.getElementById("results")!;
if (view) {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 450)); });
  results.remove();
}
else {
  const messages: string[] = [];
  const check = (ok: unknown, message: string) => {
    if (!ok) throw new Error(message);
    messages.push(`PASS ${message}`);
  };
  const collapsed = () => document.querySelector(".collapsed-lyric__track")?.textContent;
  try {
    const rows = [...document.querySelectorAll<HTMLElement>(".lyrics-view__line:not([data-lyric-offscreen])")];
    check(rows.length === 8 && rows.every((row) => text.includes(row.textContent ?? "")) && collapsed() === text[2],
      "Artist/title metadata removed from collapsed, classic and vinyl lyrics");

    const read = createSmtcLyricReader();
    const live = { ...state, sourceApp: "lyrics-player.exe", artist: `${artist} - ${trackTitle}`, title: "第一句歌词", durationMs: 0, positionMs: 0, hasTimeline: false };
    await render(read(live, 1000));
    const before = queries.length;
    check(queries[queries.length - 1] === live.title, "Before detection a new title gets a normal shared lyrics lookup");
    await render(read({ ...live, title: `第二句歌词 - ${artist} - ${trackTitle}` }, 3000));
    check(collapsed() === "第二句歌词" && queries.length === before && !document.querySelector(".lyrics-view"),
      "Live SMTC Title is shown alone and not looked up as another song");
    await render(read({ ...live, title: `第三句歌词 · ${artist}` }, 5000));
    check(collapsed() === "第三句歌词" && queries.length === before
      && document.querySelector(".music-player__track")?.textContent === "第三句歌词"
      && document.querySelector(".music-vinyl__track")?.textContent === "第三句歌词",
    "Collapsed and both expanded views follow live lyric titles without repeated lookups");
    await render(read({ ...live, title: "下一首", artist: "新歌手" }, 7000));
    check(queries.length === before + 1 && queries[queries.length - 1] === "下一首" && collapsed() === "下一首 · 新歌手",
      "A real track change restores normal lyrics lookup and title/artist fallback");
    document.documentElement.dataset.testResult = "passed";
  } catch (error) {
    messages.push(`FAIL ${String(error)}`);
    document.documentElement.dataset.testResult = "failed";
  }
  results.textContent = messages.join("\n");
}
