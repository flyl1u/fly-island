import assert from "node:assert/strict";
import test from "node:test";
import {
  advanceSmtcLyricTracker,
  cleanLyricLine,
  createSmtcLyricReader,
  formatFallbackLyric,
  INITIAL_SMTC_LYRIC_TRACKER,
  stripTrailingTrackInfo,
} from "../../src/features/media/lyrics/lyricClean.ts";
import { DEFAULT_MEDIA_STATE } from "../../src/features/media/mediaState.ts";
import { parseLrc, trackKey } from "../../src/features/media/lyrics/lrc.ts";
import { isSameTrack, steadyAnchor } from "../../src/features/media/positionAnchor.ts";

test("stripTrailingTrackInfo removes appended artist and title suffixes without touching real lyrics", () => {
  assert.equal(stripTrailingTrackInfo("想念是会呼吸的痛 - 梁静茹 - 会呼吸的痛", "会呼吸的痛", "梁静茹"), "想念是会呼吸的痛");
  assert.equal(stripTrailingTrackInfo("故事的小黄花 · 周杰伦", "晴天", "周杰伦"), "故事的小黄花");
  assert.equal(stripTrailingTrackInfo("Yesterday all my troubles - The Beatles", "Yesterday", "The Beatles"), "Yesterday all my troubles");
  assert.equal(stripTrailingTrackInfo("划一根火柴 - 夜晚的风", "余香", "张小九"), "划一根火柴 - 夜晚的风");
  assert.equal(stripTrailingTrackInfo("夜雨 - 微光", "微光", "林歌"), "夜雨");
  assert.equal(stripTrailingTrackInfo("夜雨 — 微光 (Live)", "微光", "林歌"), "夜雨");
  assert.equal(stripTrailingTrackInfo("晴天", "晴天", "周杰伦"), "晴天");
});

test("word spans lose only the appended text, preserving the sung word times and translation", () => {
  const [line] = parseLrc("[offset:+100]\n[00:01.00]<00:01.00>夜雨<00:02.00>轻轻落下 - 林歌 - 微光<00:04.00>");
  const cleaned = cleanLyricLine({ ...line, translation: "Rain falls softly · 林歌" }, "微光", "林歌");
  assert.equal(cleaned.timeMs, line.timeMs);
  assert.equal(cleaned.text, "夜雨轻轻落下");
  assert.equal(cleaned.translation, "Rain falls softly");
  assert.deepEqual(cleaned.words, [line.words[0], { ...line.words[1], text: "轻轻落下" }]);
  const [separate] = parseLrc("[00:01.00]<00:01.00>夜雨<00:02.00> - 林歌<00:03.00> - 微光<00:04.00>");
  assert.deepEqual(cleanLyricLine(separate, "微光", "林歌").words, [separate.words[0]]);
  const unchanged = { timeMs: 0, text: "划一根火柴 - 夜晚的风" };
  assert.equal(cleanLyricLine(unchanged, "余香", "张小九"), unchanged);
});

test("SMTC lyric streaming detection strips artist/title from live lyric lines", () => {
  const first = {
    sourceApp: "cloudmusic.exe", title: "第一句歌词", artist: "梁静茹 - 会呼吸的痛",
    durationMs: 240_000, positionMs: 12_000, now: 10_000,
  };
  let tracker = advanceSmtcLyricTracker(INITIAL_SMTC_LYRIC_TRACKER, first);
  assert.equal(tracker.streaming, false);
  tracker = advanceSmtcLyricTracker(tracker, { ...first, title: "第二句歌词", positionMs: 15_000, now: 13_000 });
  assert.equal(tracker.streaming, true);
  assert.equal(formatFallbackLyric("第二句歌词", first.artist, tracker.streaming), "第二句歌词");
  assert.equal(formatFallbackLyric("第二句歌词 - 梁静茹", first.artist, tracker.streaming), "第二句歌词");
  assert.equal(formatFallbackLyric("第二句歌词 - 梁静茹 - 会呼吸的痛", first.artist, tracker.streaming), "第二句歌词");
});

test("live Title changes keep the track identity and stop at a real song or player change", () => {
  const read = createSmtcLyricReader();
  const state = { ...DEFAULT_MEDIA_STATE, sourceApp: "player.exe", activeSessionId: "player.exe", title: "First line",
    artist: "Singer", durationMs: 240_000, positionMs: 12_000, updatedAt: 10_000, playbackStatus: "playing" };
  const first = read(state, 10_000);
  const second = read({ ...state, title: "Second line - Singer", positionMs: 15_000, updatedAt: 13_000 }, 13_000);
  assert.equal(first.smtcLyricTrackTitle, undefined);
  assert.equal(second.title, "Second line");
  assert.equal(trackKey(second), trackKey(first));
  assert.equal(isSameTrack(first, second), true);
  assert.deepEqual(steadyAnchor(first, second), { positionMs: 12_000, updatedAt: 10_000 });
  const nextSong = read({ ...state, title: "Actual next song", durationMs: 220_000, positionMs: 500 }, 15_000);
  assert.equal(nextSong.smtcLyricTrackTitle, undefined);
  assert.notEqual(trackKey(nextSong), trackKey(second));
  assert.equal(isSameTrack(second, nextSong), false);
  const newPlayer = read({ ...state, sourceApp: "new-player.exe", title: "Another title" }, 17_000);
  assert.equal(newPlayer.smtcLyricTrackTitle, undefined);
});

test("untimed lyric streams use a stable identity, but an actual track id change starts a new one", () => {
  const read = createSmtcLyricReader();
  const state = { ...DEFAULT_MEDIA_STATE, sourceApp: "untimed.exe", title: "第一句", artist: "林歌 - 微光", trackId: "1" };
  const first = read(state, 1_000);
  const second = read({ ...state, title: "第二句 - 林歌 - 微光" }, 3_000);
  assert.equal(second.title, "第二句");
  assert.equal(trackKey(second), trackKey(first));
  assert.equal(isSameTrack(first, second), true);
  const next = read({ ...state, trackId: "2", title: "新歌" }, 5_000);
  assert.equal(next.smtcLyricTrackTitle, undefined);
  assert.notEqual(trackKey(next), trackKey(second));
});

test("formatFallbackLyric avoids duplicating artist when title already contains it", () => {
  assert.equal(formatFallbackLyric("周杰伦 - 晴天", "周杰伦", false), "周杰伦 - 晴天");
  assert.equal(formatFallbackLyric("晴天", "周杰伦", false), "晴天 · 周杰伦");
});
