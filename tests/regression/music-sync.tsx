import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import "../../src/styles/tokens.css";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import { MEDIA_SESSION_CHANGED_EVENT, type MediaState, type PlayModeRejections } from "../../src/features/media/api";
import { DEFAULT_MEDIA_STATE } from "../../src/features/media/mediaState";
import { MusicPlayerFooter } from "../../src/features/media/MusicPlayerFooter";
import { MusicWaveButton } from "../../src/features/media/MusicWaveButton";
import { useMediaState } from "../../src/features/media/useMediaState";

Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: true });
localStorage.setItem(LOCALE_STORAGE_KEY, "zh-CN");
localStorage.setItem("fly-island-music-sources", JSON.stringify([{ id: "cloudmusic.exe", label: "网易云音乐" }]));

const sessionId = "cloudmusic.exe";
let player: MediaState = {
  ...DEFAULT_MEDIA_STATE, available: true, title: "晴天", sourceApp: sessionId, activeSessionId: sessionId,
  playbackStatus: "playing", positionMs: 24_000, durationMs: 240_000, updatedAt: Date.now(),
  hasTimeline: true, canSeek: true, canNext: true, canPrevious: true,
  shuffleActive: false, repeatMode: "none", canShuffle: true, canRepeat: true,
  sessions: [{ id: sessionId, label: "网易云音乐", playing: true }],
};
const changed = () => emit(MEDIA_SESSION_CHANGED_EVENT);

function pending<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

let blockedRead: ReturnType<typeof pending<MediaState>> | undefined;
let transport = pending<MediaState>();
let modeRequest = pending<PlayModeRejections>();
const seeks: Array<{ position: number; reply: ReturnType<typeof pending<MediaState>> }> = [];
let readIsBlocked = false;
mockIPC((command, payload) => {
  switch (command) {
    case "get_media_state": {
      const read = blockedRead;
      blockedRead = undefined;
      if (read) {
        readIsBlocked = true;
        return read.promise;
      }
      return { ...player, updatedAt: Date.now() };
    }
    case "media_play_pause":
    case "media_next":
    case "media_previous":
      return transport.promise;
    case "media_seek": {
      const reply = pending<MediaState>();
      seeks.push({ position: Number((payload as { positionMs: number }).positionMs), reply });
      return reply.promise;
    }
    case "media_set_play_mode": return modeRequest.promise;
    case "get_audio_level": return { active: true, peak: 0.5, updatedAt: Date.now() };
    default: return null;
  }
}, { shouldMockEvents: true });

function Player() {
  const media = useMediaState(true, true);
  const state = media.mediaState;
  return (
    <article data-status={state.playbackStatus} data-position={state.positionMs}>
      <h1>{state.title}</h1>
      <MusicWaveButton isAvailable={state.available} isPlaying={state.playbackStatus === "playing"}
        audioPeak={state.audioPeak} volume={state.volume} label="音乐" onClick={() => {}} />
      <MusicPlayerFooter mediaState={state} durationMs={state.durationMs}
        isTrackChanging={media.isMediaTrackChanging} volumeRevealed={false}
        onPlayPause={() => void media.runMediaCommand("media_play_pause")}
        onNext={() => void media.runMediaCommand("media_next")}
        onPrevious={() => void media.runMediaCommand("media_previous")}
        onSeek={(position) => void media.seekTo(position)}
        onSetPlayMode={(mode) => void media.setPlayMode(mode)} vinyl />
    </article>
  );
}

const root = createRoot(document.getElementById("fixture")!);
const results = document.getElementById("results")!;
const labels: string[] = [];
function check(condition: unknown, label: string) {
  if (!condition) throw new Error(label);
  labels.push(`PASS ${label}`);
}
const latest = () => document.querySelector<HTMLElement>("article")!;
const playButton = ".music-control-button--primary";
const modeButton = ".music-mode-menu > button";
const click = (selector: string) => act(async () => { document.querySelector<HTMLElement>(selector)!.click(); });
const keySeek = (key: string) => act(async () => {
  document.querySelector(".music-progress__hit")!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
});
const publish = (patch: Partial<MediaState>) => act(async () => {
  player = { ...player, ...patch };
  await changed();
});

try {
  await act(async () => root.render(<StrictMode><I18nProvider><Player /></I18nProvider></StrictMode>));
  check(latest().dataset.status === "playing", "初次读取显示实际播放状态");

  const oldPlaying = { ...player };
  const oldRead = pending<MediaState>();
  blockedRead = oldRead;
  await act(changed);
  check(readIsBlocked, "操作前的旧读数保持在途");
  await click(playButton);
  check(latest().dataset.status === "paused"
    && document.querySelector(".music-wave-button--paused")
    && document.querySelector(playButton)?.getAttribute("aria-label") === "播放",
  "暂停无需等待 IPC，收起波形和展开按钮同一帧响应");
  await act(async () => {
    player = { ...player, playbackStatus: "paused", positionMs: 24_200 };
    transport.resolve(player);
  });
  const freshRead = pending<MediaState>();
  blockedRead = freshRead;
  await act(async () => oldRead.resolve(oldPlaying));
  check(latest().dataset.status === "paused" && document.querySelector(".music-wave-button--paused"),
    "操作前的播放读数到达后，两种视图依然暂停");
  await act(async () => freshRead.resolve(player));
  await publish({ playbackStatus: "playing" });
  check(latest().dataset.status === "playing" && document.querySelector(".music-wave-button--playing"),
    "播放器内恢复事件立即更新展开和收起状态");
  const slowMetadata = pending<MediaState>();
  blockedRead = slowMetadata;
  await act(changed);
  await act(async () => {
    player = { ...player, playbackStatus: "paused" };
    await emit(MEDIA_SESSION_CHANGED_EVENT, { sessionId, playing: false, observedAt: Date.now() + 1 });
  });
  check(latest().dataset.status === "paused" && document.querySelector(".music-wave-button--paused"),
    "播放器内暂停直接更新两种视图，封面和元数据读数仍在等待");
  await act(async () => slowMetadata.resolve(oldPlaying));
  check(latest().dataset.status === "paused", "外部暂停确认后，迟到的播放读数不会恢复播放指示");
  await act(async () => {
    await emit(MEDIA_SESSION_CHANGED_EVENT, { sessionId, playing: true, observedAt: oldPlaying.updatedAt });
  });
  check(latest().dataset.status === "paused", "更早的播放事件也不能覆盖新的暂停");

  for (const [label, title] of [["下一首", "七里香"], ["上一首", "晴天"]]) {
    const oldTrack = player;
    transport = pending<MediaState>();
    await click(`.music-transport button[aria-label="${label}"]`);
    check(document.querySelector(playButton)?.getAttribute("aria-busy") === "true", `${label}立即给出切歌反馈`);
    await publish({ title, positionMs: 0, playbackStatus: "playing" });
    await act(async () => transport.resolve(oldTrack));
    check(document.querySelector("h1")?.textContent === title && latest().dataset.status === "playing",
      `${label}的旧命令回包不会覆盖新歌和播放状态`);
  }

  const slider = document.querySelector<HTMLElement>(".music-progress__hit")!;
  const sliderBox = slider.getBoundingClientRect();
  const drag = (type: string, ratio: number) => act(async () => {
    slider.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0,
      pointerId: 1, clientX: sliderBox.left + ratio * sliderBox.width }));
  });
  await drag("pointerdown", 0.25);
  await drag("pointermove", 0.50);
  check(slider.getAttribute("aria-valuenow") === "120" && seeks.length === 0, "拖动中进度立即跟随指针，松手才发送命令");
  await drag("pointerup", 0.50);
  check(seeks.length === 1 && Math.abs(seeks[0].position - 120_000) < 1_000, "松手即显示并发送拖动目标");
  await act(async () => {
    player = { ...player, positionMs: seeks[0].position };
    seeks[0].reply.resolve(oldPlaying);
  });

  await keySeek("Home");
  await keySeek("End");
  check(seeks.length === 3 && seeks[2].position === 240_000 && Number(latest().dataset.position) === 240_000,
    "快速连续跳转立即显示最后一个目标");
  await act(async () => seeks[1].reply.resolve({ ...player, positionMs: 0 }));
  check(Number(latest().dataset.position) === 240_000, "旧跳转回包不会让进度条跳回去");
  await publish({ positionMs: 240_000, playbackStatus: "paused" });
  await act(async () => seeks[2].reply.resolve(player));
  await publish({ positionMs: 90_000 });
  check(Number(latest().dataset.position) === 90_000, "确认一次岛上跳转后，播放器仍能主动校正进度");

  await click(modeButton);
  await click('[role="menuitemradio"][data-play-mode="track"]');
  check(document.querySelector(modeButton)?.getAttribute("data-play-mode") === "track",
    "选中单曲循环立即更新菜单状态");
  await publish({});
  check(document.querySelector(modeButton)?.getAttribute("data-play-mode") === "track",
    "播放模式旧读数不会撤销进行中的设置");
  await act(async () => {
    player = { ...player, repeatMode: "track" };
    modeRequest.resolve({ shuffleRejected: false, repeatRejected: false });
  });
  check(document.querySelector(modeButton)?.getAttribute("data-play-mode") === "track", "确认后保留选中的播放模式");

  transport = pending<MediaState>();
  await click(playButton);
  await act(async () => transport.reject(new Error("播放器拒绝继续")));
  check(latest().dataset.status === "paused", "播放器拒绝命令时恢复实际状态");

  results.textContent = labels.join("\n");
  document.documentElement.dataset.testResult = "passed";
} catch (error) {
  results.textContent = [...labels, `FAIL ${String(error)}`].join("\n");
  document.documentElement.dataset.testResult = "failed";
} finally {
  await act(async () => root.unmount());
}
