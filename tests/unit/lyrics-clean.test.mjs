import assert from "node:assert/strict";
import test from "node:test";
import {
  advanceSmtcLyricTracker,
  formatFallbackLyric,
  INITIAL_SMTC_LYRIC_TRACKER,
  stripTrailingTrackInfo,
} from "../../src/features/media/lyrics/lyricClean.ts";
import { isSeekConfirmed, withSessionPlayingIntent } from "../../src/features/media/positionAnchor.ts";
import { normalizeSettings } from "../../src/features/appearance/settings.ts";
import { featurePreviewMode } from "../../src/windows/settings/appearancePreview.ts";

test("stripTrailingTrackInfo removes appended artist and title suffixes without touching real lyrics", () => {
  assert.equal(stripTrailingTrackInfo("想念是会呼吸的痛 - 梁静茹 - 会呼吸的痛", "会呼吸的痛", "梁静茹"), "想念是会呼吸的痛");
  assert.equal(stripTrailingTrackInfo("故事的小黄花 · 周杰伦", "晴天", "周杰伦"), "故事的小黄花");
  assert.equal(stripTrailingTrackInfo("Yesterday all my troubles - The Beatles", "Yesterday", "The Beatles"), "Yesterday all my troubles");
  assert.equal(stripTrailingTrackInfo("划一根火柴 - 夜晚的风", "余香", "张小九"), "划一根火柴 - 夜晚的风");
  assert.equal(stripTrailingTrackInfo("晴天", "晴天", "周杰伦"), "晴天");
});

test("SMTC lyric streaming detection strips artist/title from live lyric lines", () => {
  let tracker = INITIAL_SMTC_LYRIC_TRACKER;
  tracker = advanceSmtcLyricTracker(tracker, {
    sourceApp: "cloudmusic.exe",
    title: "第一句歌词",
    artist: "梁静茹 - 会呼吸的痛",
    durationMs: 240_000,
    positionMs: 12_000,
    now: 10_000,
  });
  assert.equal(tracker.streaming, false);

  // Next lyric line arrives 3 seconds later with the same duration and advancing position.
  tracker = advanceSmtcLyricTracker(tracker, {
    sourceApp: "cloudmusic.exe",
    title: "第二句歌词",
    artist: "梁静茹 - 会呼吸的痛",
    durationMs: 240_000,
    positionMs: 15_000,
    now: 13_000,
  });
  assert.equal(tracker.streaming, true);
  assert.equal(formatFallbackLyric("第二句歌词", "梁静茹 - 会呼吸的痛", tracker.streaming), "第二句歌词");
  assert.equal(formatFallbackLyric("第二句歌词 - 梁静茹", "梁静茹 - 会呼吸的痛", tracker.streaming), "第二句歌词");
});

test("formatFallbackLyric avoids duplicating artist when title already contains it", () => {
  assert.equal(formatFallbackLyric("周杰伦 - 晴天", "周杰伦", false), "周杰伦 - 晴天");
  assert.equal(formatFallbackLyric("晴天", "周杰伦", false), "晴天 · 周杰伦");
});

test("optimistic session playing intent and seek confirmation work cleanly", () => {
  const sessions = [{ id: "ncm", label: "NetEase", playing: false }, { id: "edge", label: "Edge", playing: false }];
  const next = withSessionPlayingIntent(sessions, "ncm", true);
  assert.equal(next[0].playing, true);
  assert.equal(next[1].playing, false);
  assert.equal(withSessionPlayingIntent(next, "ncm", true), next);

  assert.equal(isSeekConfirmed(30_200, 120_000, 1000, 1100, true), false);
  assert.equal(isSeekConfirmed(120_300, 120_000, 1000, 1150, true), true);
});

test("lyrics and waveform color settings normalize valid hex values and trigger island preview", () => {
  const base = normalizeSettings({});
  assert.equal(base.lyricTextColor, "");
  assert.equal(base.lyricFilledColor, "");
  assert.equal(base.lyricUnfilledColor, "");
  assert.equal(base.musicWaveColor, "");

  const custom = normalizeSettings({
    lyricTextColor: "#F8FAFC",
    lyricFilledColor: "#3AE489",
    lyricUnfilledColor: "#94A3B8",
    musicWaveColor: "#60A5FA",
  });
  assert.equal(custom.lyricTextColor, "#F8FAFC");
  assert.equal(custom.lyricFilledColor, "#3AE489");
  assert.equal(custom.lyricUnfilledColor, "#94A3B8");
  assert.equal(custom.musicWaveColor, "#60A5FA");

  const invalid = normalizeSettings({
    lyricTextColor: "red",
    lyricFilledColor: "#12345",
    lyricUnfilledColor: 123,
    musicWaveColor: "not-a-color",
  });
  assert.equal(invalid.lyricTextColor, "");
  assert.equal(invalid.lyricFilledColor, "");
  assert.equal(invalid.lyricUnfilledColor, "");
  assert.equal(invalid.musicWaveColor, "");

  assert.equal(featurePreviewMode(base, { ...base, lyricTextColor: "#F8FAFC" }), "lyrics");
  assert.equal(featurePreviewMode(base, { ...base, lyricFilledColor: "#3AE489" }), "lyrics");
  assert.equal(featurePreviewMode(base, { ...base, lyricUnfilledColor: "#94A3B8" }), "lyrics");
  assert.equal(featurePreviewMode(base, { ...base, musicWaveColor: "#60A5FA" }), "musicWave");
});
