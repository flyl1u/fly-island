import "../../src/styles/tokens.css";
import { act, StrictMode, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nProvider } from "../../src/i18n";
import type { MediaRepeatMode, MediaState } from "../../src/features/media/api";
import { DEFAULT_MEDIA_STATE } from "../../src/features/media/mediaState";
import { MusicPlayerPanel } from "../../src/features/media/MusicPlayerPanel";
import { MusicWaveButton } from "../../src/features/media/MusicWaveButton";
import { useMediaState } from "../../src/features/media/useMediaState";
import { useCollapsedWheelSwitch } from "../../src/windows/island/useCollapsedWheelSwitch";
import { useHeaderWheelPages } from "../../src/windows/island/useHeaderWheelPages";
import type { IslandPage } from "../../src/windows/island/types";

Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: true });
localStorage.setItem("fly-island-locale", "zh-CN");
localStorage.removeItem("fly-island-media-diagnostics-dismissed");

const COVER = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#6a4c93"/></svg>')}`;
let serverState: MediaState = {
  ...DEFAULT_MEDIA_STATE,
  available: true,
  playbackStatus: "playing",
  title: "晴天",
  artist: "周杰伦",
  album: "叶惠美",
  thumbnail: COVER,
  durationMs: 269_000,
  positionMs: 42_000,
  hasTimeline: true,
  canSeek: true,
  canNext: true,
  canPrevious: true,
  canShuffle: true,
  shuffleActive: false,
  canRepeat: true,
  repeatMode: "none",
  volume: 0.5,
  sourceApp: "Spotify.exe",
  activeSessionId: "Spotify.exe",
  sessions: [{ id: "Spotify.exe", label: "Spotify", playing: true }],
  updatedAt: Date.now(),
};

const calls: Array<{ command: string; payload: Record<string, unknown> }> = [];
let settingsOpened = 0;
let rejectRepeat = false;
const diagnosticPlayers = [{
  sourceAppId: "other.exe", label: "Other", status: "noTimeline", hasSession: true, hasTimeline: false,
  hasPluginTrackId: false, exePath: null, directory: null, version: null, neteasePluginState: null,
}];

mockIPC((command, payload) => {
  const args = (payload ?? {}) as Record<string, unknown>;
  if (command === "plugin:event|listen") return 1;
  if (command === "plugin:event|unlisten") return null;
  if (command === "get_audio_level") return { active: true, peak: 0.4, updatedAt: Date.now() };
  if (command === "get_lyrics") return null;
  if (command === "get_media_diagnostics") return { players: diagnosticPlayers };
  if (command === "get_media_state") return { ...serverState, updatedAt: Date.now() };
  if (command === "media_set_volume") {
    calls.push({ command, payload: args });
    serverState = { ...serverState, volume: Number(args.level), updatedAt: Date.now() };
    return serverState;
  }
  if (command === "media_set_play_mode") {
    calls.push({ command, payload: args });
    if (typeof args.shuffle === "boolean") serverState = { ...serverState, shuffleActive: args.shuffle };
    if (args.repeat && !rejectRepeat) serverState = { ...serverState, repeatMode: args.repeat as MediaRepeatMode };
    return { shuffleRejected: false, repeatRejected: Boolean(args.repeat && rejectRepeat) };
  }
  return null;
});

const COLLAPSED_ITEMS = ["lyrics", "todo", "agent"] as const;
const PAGES: IslandPage[] = ["todo", "music", "clipboard"];

type HarnessProps = {
  tucked?: boolean;
  expandedWidth?: number;
  expandedScale?: number;
  onWaveClick?: () => void;
};

function Harness({ tucked = false, expandedWidth = 560, expandedScale = 1, onWaveClick }: HarnessProps) {
  const islandRef = useRef<HTMLElement>(null);
  const [itemIndex, setItemIndex] = useState(0);
  const [page, setPage] = useState<IslandPage>("music");
  const media = useMediaState(true, true, false);

  useCollapsedWheelSwitch(islandRef, tucked ? null : (dir) => {
    setItemIndex((index) => (index + dir + COLLAPSED_ITEMS.length) % COLLAPSED_ITEMS.length);
  });

  useHeaderWheelPages({
    enabled: true,
    mode: "expanded",
    page,
    pages: PAGES,
    onPageChange: setPage,
  });

  return (
    <I18nProvider>
      <section
        ref={islandRef}
        className={`island test-collapsed${tucked ? " island--tucked" : ""}`}
        data-collapsed-item={COLLAPSED_ITEMS[itemIndex]}
      >
        <div className="island__text-slot test-collapsed__text">{COLLAPSED_ITEMS[itemIndex]}</div>
        <MusicWaveButton
          isAvailable={media.mediaState.available}
          isPlaying={media.mediaState.playbackStatus === "playing"}
          audioPeak={media.mediaState.audioPeak}
          volume={media.mediaState.volume}
          label="打开音乐控制"
          onClick={() => onWaveClick?.()}
        />
      </section>

      <section
        className="island island--expanded test-expanded"
        data-page={page}
        style={{ width: `${expandedWidth}px`, transform: `scale(${expandedScale})`, transformOrigin: "top center" }}
      >
        <header className="island__header">
          <span className="test-expanded__page">page:{page}</span>
        </header>
        <div className="test-expanded__body">
          <MusicPlayerPanel
            mediaState={media.mediaState}
            isTrackChanging={false}
            commandError={media.mediaCommandError}
            onOpenSettings={() => { settingsOpened += 1; }}
            onPlayPause={() => {}}
            onNext={() => {}}
            onPrevious={() => {}}
            onSetVolume={media.setVolume}
            onSetPlayMode={(playMode) => void media.setPlayMode(playMode)}
            onTogglePageStyle={() => {}}
          />
        </div>
      </section>
    </I18nProvider>
  );
}

const fixture = document.getElementById("fixture")!;
const results = document.getElementById("results")!;
const root = createRoot(fixture);
const messages: string[] = [];

function check(condition: unknown, label: string) {
  if (!condition) throw new Error(label);
  messages.push(`PASS ${label}`);
}

const wait = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const volumeCalls = () => calls.filter((entry) => entry.command === "media_set_volume");
const box = (selector: string) => document.querySelector<HTMLElement>(selector)!.getBoundingClientRect();

let mountId = 0;

async function mount(props: HarnessProps = {}, remount = false) {
  if (remount) mountId += 1;
  await act(async () => {
    root.render(<StrictMode><Harness key={mountId} {...props} /></StrictMode>);
    await new Promise((resolve) => setTimeout(resolve, 80));
  });
}

async function wheel(target: Element, init: WheelEventInit) {
  let event!: WheelEvent;
  await act(async () => {
    event = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaMode: 0, ...init });
    target.dispatchEvent(event);
    await new Promise((resolve) => setTimeout(resolve, 90));
  });
  return event;
}

try {
  let waveClicks = 0;
  await mount({ onWaveClick: () => { waveClicks += 1; } });

  // D3: Collapsed waveform wheel adjusts volume without switching collapsed item or shifting layout.
  const collapsed = document.querySelector<HTMLElement>(".test-collapsed")!;
  const textSlot = document.querySelector<HTMLElement>(".test-collapsed__text")!;
  const wave = document.querySelector<HTMLButtonElement>(".music-wave-button")!;
  const collapsedWidthBefore = collapsed.getBoundingClientRect().width;
  const textRightBefore = textSlot.getBoundingClientRect().right;
  const itemBefore = collapsed.dataset.collapsedItem;

  calls.length = 0;
  await wheel(wave, { deltaY: -100 });
  check(volumeCalls().length === 1 && Math.abs(Number(volumeCalls()[0].payload.level) - 0.52) < 0.001,
    "收起岛波形上滚一格调用一次 media_set_volume 且音量上升 0.02");
  check(collapsed.dataset.collapsedItem === itemBefore,
    "收起岛波形上滚轮不切换收起岛当前显示项");
  check(wave.querySelector(".music-wave-button__volume")?.textContent === "52%"
    && wave.getAttribute("aria-label")?.includes("系统音量 52%")
    && wave.getAttribute("aria-label")!.includes("系统音量 52%"),
    "波形滚轮时显示 52% 反馈并更新 aria-label（岛上不用悬停提示）");
  check(Math.abs(collapsed.getBoundingClientRect().width - collapsedWidthBefore) < 0.5
    && Math.abs(textSlot.getBoundingClientRect().right - textRightBefore) < 0.5,
    "波形音量反馈不改变收起岛宽度和其他元素位置");

  // Ctrl+wheel is ignored.
  calls.length = 0;
  await wheel(wave, { deltaY: -100, ctrlKey: true });
  check(volumeCalls().length === 0, "波形上按住 Ctrl 滚轮不调音量");

  // Click on waveform still triggers onClick.
  await act(async () => wave.click());
  check(waveClicks === 1, "点击波形仍打开音乐页");

  // Wheel on text area switches collapsed item and does not adjust volume.
  calls.length = 0;
  await wheel(textSlot, { deltaY: -100 });
  check(collapsed.dataset.collapsedItem !== itemBefore && volumeCalls().length === 0,
    "收起岛文字区滚轮正常切换显示项，不调用 media_set_volume");

  // Tucked island ignores waveform wheel.
  await mount({ tucked: true });
  calls.length = 0;
  await wheel(document.querySelector(".music-wave-button")!, { deltaY: -100 });
  check(volumeCalls().length === 0, "贴边收起时不响应波形滚轮");
  await mount();

  // D5 + D4 layout geometry at standard 520px panel width.
  const controlsBox = box(".music-player__controls");
  const playBox = box(".music-control-button--primary");
  const modeBox = box("[data-play-mode]");
  const volumeBtnBox = box(".music-volume__button");
  const controlsCenter = (controlsBox.left + controlsBox.right) / 2;
  const playCenter = (playBox.left + playBox.right) / 2;
  check(Math.abs(playCenter - controlsCenter) <= 1, "播放/暂停按钮严格位于控制行正中");
  check(modeBox.right < playBox.left && playBox.right < volumeBtnBox.left && Math.abs(modeBox.width - volumeBtnBox.width) < 0.5
    && Math.abs((playCenter - (modeBox.left + modeBox.width / 2)) - ((volumeBtnBox.left + volumeBtnBox.width / 2) - playCenter)) < 1,
    "控制行为播放模式 · 上一首 · 播放 · 下一首 · 音量，两侧按钮对称");

  // D4: Expanded music page body wheel does NOT change volume; only scrolling on the volume control does.
  const expanded = document.querySelector<HTMLElement>(".test-expanded")!, header = document.querySelector<HTMLElement>(".island__header")!;
  const beforeLevel = serverState.volume;
  calls.length = 0;
  const bodyWheelEvent = await wheel(document.querySelector(".music-player")!, { deltaY: -100 });
  await wait(120);
  check(volumeCalls().length === 0 && !bodyWheelEvent.defaultPrevented && !document.querySelector(".music-volume--expanded"), "音乐页正文空白处滚轮不再调节音量也不拦截滚轮");
  await wheel(document.querySelector(".music-volume__button")!, { deltaY: -100 });
  await wait(200);
  const playCenterExpanded = (box(".music-control-button--primary").left + box(".music-control-button--primary").right) / 2;
  check(volumeCalls().length === 1 && Math.abs(Number(volumeCalls()[0].payload.level) - (beforeLevel + 0.02)) < 0.001 && expanded.dataset.page === "music" && Boolean(document.querySelector(".music-volume--expanded")), "鼠标放在音量图标上滚动滚轮调音量并短暂展开滑条，页面不变");
  check(Math.abs(playCenterExpanded - playCenter) <= 0.5 && box(".music-volume__tray").left >= volumeBtnBox.right - 0.5 && box(".music-volume__tray").right <= controlsBox.right + 0.5, "音量滑条在喇叭右侧展开，不挤动中间播放控制，不出控制行");
  calls.length = 0;
  await wheel(header, { deltaY: 100 });
  check(expanded.dataset.page !== "music" && volumeCalls().length === 0, "展开顶栏滚轮仍切页且不触发音量调节");

  // Remount back on music page to test mute toggle, slider keyboard, shuffle, repeat.
  await mount({}, true);
  const volBtn = () => document.querySelector<HTMLButtonElement>(".music-volume__button")!;
  const slider = () => document.querySelector<HTMLElement>(".music-volume__slider")!;
  const preMuteVolume = serverState.volume;
  calls.length = 0;
  await act(async () => volBtn().click());
  await wait(90);
  check(serverState.volume === 0 && volBtn().getAttribute("aria-label")!.includes("系统音量：已静音"),
    "点击喇叭图标静音并更新系统音量提示");
  await act(async () => volBtn().click());
  await wait(90);
  check(Math.abs(serverState.volume - preMuteVolume) < 0.001,
    "再次点击喇叭图标恢复上次非零音量");

  // Keyboard ±5% on volume slider.
  await act(async () => {
    volBtn().focus();
    await new Promise((resolve) => setTimeout(resolve, 30));
    slider().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 90));
  });
  check(Math.abs(serverState.volume - Math.min(1, preMuteVolume + 0.05)) < 0.001,
    "音量滑条键盘方向键每次步进 5%");

  // Pointer drag on volume slider emits throttled media_set_volume.
  await wait(220);
  calls.length = 0;
  const trackRect = document.querySelector<HTMLElement>(".music-volume__track")!.getBoundingClientRect();
  await act(async () => {
    slider().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 3, clientX: trackRect.left + trackRect.width * 0.25, clientY: trackRect.top + 2 }));
    slider().dispatchEvent(new PointerEvent("pointermove", { bubbles: true, button: 0, pointerId: 3, clientX: trackRect.left + trackRect.width * 0.8, clientY: trackRect.top + 2 }));
    slider().dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0, pointerId: 3, clientX: trackRect.left + trackRect.width * 0.8, clientY: trackRect.top + 2 }));
    await new Promise((resolve) => setTimeout(resolve, 120));
  });
  check(volumeCalls().length >= 1 && Math.abs(serverState.volume - 0.8) <= 0.02,
    "拖动音量滑条实时节流发送 media_set_volume 并落到最终位置");

  // Each selection sends absolute values to the displayed session.
  const modeBtn = () => document.querySelector<HTMLButtonElement>(".music-mode-menu > button")!;
  const menu = () => document.querySelector<HTMLElement>(".music-mode-menu__popup");
  const item = (mode: string) => menu()!.querySelector<HTMLButtonElement>(`[role=menuitemradio][data-play-mode=${mode}]`)!;
  check(modeBtn().dataset.playMode === "order" && modeBtn().getAttribute("aria-label") === "播放模式：顺序播放 · 播放模式和设置"
    && modeBtn().getAttribute("aria-haspopup") === "menu" && !menu(),
    "不循环、不随机时显示顺序播放，菜单收起");
  await act(async () => modeBtn().click());
  check(menu() && modeBtn().getAttribute("aria-expanded") === "true"
    && menu()!.querySelectorAll("[role=menuitemradio]").length === 4
    && menu()!.querySelectorAll("[role=menuitem]").length === 2 && Boolean(menu()!.querySelector(".music-page-style-item"))
    && item("order").getAttribute("aria-checked") === "true" && document.activeElement === item("order"),
    "点开菜单：四种播放模式（当前项打勾并聚焦）加样式切换和音乐设置");
  const popupBox = menu()!.getBoundingClientRect();
  check(popupBox.bottom <= modeBtn().getBoundingClientRect().top, "菜单在按钮上方展开");
  await act(async () => menu()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  check(!menu() && document.activeElement === modeBtn(), "Esc 收起菜单，焦点回到按钮");
  for (const [mode, label, change] of [
    ["list", "列表循环", { repeat: "list" }],
    ["track", "单曲循环", { repeat: "track" }],
    ["shuffle", "随机播放", { shuffle: true }],
    ["order", "顺序播放", { shuffle: false, repeat: "none" }],
  ] as const) {
    calls.length = 0;
    await act(async () => modeBtn().click());
    await act(async () => item(mode).click());
    await wait(120);
    check(!menu() && modeBtn().dataset.playMode === mode && modeBtn().getAttribute("aria-label")?.startsWith(`播放模式：${label}`)
      && calls.length === 1 && calls[0].command === "media_set_play_mode"
      && JSON.stringify(calls[0].payload) === JSON.stringify({ target: serverState.activeSessionId, ...change }),
      `菜单选${label}，向当前会话发送一次目标模式`);
  }
  check(serverState.shuffleActive === false && serverState.repeatMode === "none", "播放器状态与按钮显示一致");
  await act(async () => modeBtn().click());
  await act(async () => document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
  check(!menu(), "点菜单外面收起菜单");
  settingsOpened = 0;
  await act(async () => modeBtn().click());
  await act(async () => menu()!.querySelector<HTMLButtonElement>("[role=menuitem]:not(.music-page-style-item)")!.click());
  check(settingsOpened === 1 && !menu(), "菜单里的音乐设置打开设置并收起菜单");

  serverState = { ...serverState, canShuffle: false, repeatMode: "unknown" };
  await mount({}, true);
  await act(async () => modeBtn().click());
  check(item("shuffle").disabled && !item("track").disabled, "仅支持循环时禁用随机，未知循环状态可以设置");
  rejectRepeat = true;
  calls.length = 0;
  await act(async () => item("track").click());
  await wait(120);
  check(calls[0]?.payload.repeat === "track" && modeBtn().dataset.playMode === undefined && document.querySelector(".music-player__error"),
    "从未知状态直接请求单曲循环，播放器拒绝时收起播放模式并反馈失败");
  rejectRepeat = false;
  serverState = { ...serverState, canRepeat: false };
  await mount({}, true);
  const settingsButton = document.querySelector<HTMLButtonElement>('.music-transport [aria-label="音乐设置"]')!;
  await act(async () => settingsButton.click());
  check(!menu()!.querySelector("[role=menuitemradio]") && Boolean(menu()!.querySelector(".music-page-style-item")), "无播放模式能力时菜单只剩样式切换和音乐设置");
  await act(async () => menu()!.querySelector<HTMLButtonElement>("[role=menuitem]:not(.music-page-style-item)")!.click());
  check(settingsOpened === 2, "无播放模式能力时保留音乐设置入口");

  // Narrow width (300px) and minimum expanded scale (0.85) stay on one line with no overflow.
  serverState = { ...serverState, canShuffle: true, canRepeat: true };
  await mount({ expandedWidth: 340, expandedScale: 0.85 }, true);
  const narrowControls = document.querySelector<HTMLElement>(".music-player__controls")!;
  const narrowButtons = [...narrowControls.querySelectorAll<HTMLElement>(".music-transport button")];
  const sameRow = narrowButtons.every((btn) => Math.abs(btn.getBoundingClientRect().top + btn.getBoundingClientRect().height / 2 - (narrowButtons[0].getBoundingClientRect().top + narrowButtons[0].getBoundingClientRect().height / 2)) < 2);
  check(sameRow && narrowControls.scrollWidth <= narrowControls.clientWidth,
    "窄岛和最小展开缩放下控制行不换行、不溢出");

  // Scrollable MediaNotice keeps its own wheel scroll and does not adjust volume.
  serverState = { ...serverState, sourceApp: "other.exe", activeSessionId: "other.exe", hasTimeline: false, durationMs: 0 };
  await mount({}, true);
  await wait(120);
  const notice = document.querySelector<HTMLElement>(".media-notice")!;
  notice.style.boxSizing = "border-box";
  notice.style.maxHeight = "26px";
  calls.length = 0;
  const noticeEvent = await wheel(notice, { deltaY: 100 });
  check(notice.scrollHeight > notice.clientHeight && !noticeEvent.defaultPrevented && volumeCalls().length === 0,
    "可滚动兼容性提示卡片上的滚轮保持卡片滚动，不调音量");

  // Idle state: no volume control and wheel is not intercepted.
  serverState = { ...DEFAULT_MEDIA_STATE, volume: 0.5, updatedAt: Date.now() };
  await mount({}, true);
  check(!document.querySelector(".music-volume") && Boolean(document.querySelector(".music-idle")),
    "无播放（MusicIdle）时不显示音量控件");
  calls.length = 0;
  const idleEvent = await wheel(document.querySelector(".music-player")!, { deltaY: -100 });
  check(!idleEvent.defaultPrevented && volumeCalls().length === 0,
    "无播放（MusicIdle）时不拦截滚轮也不调音量");

  results.textContent = `${messages.join("\n")}\n\n全部 ${messages.length} 项检查通过。`;
  results.dataset.result = "passed";
  document.documentElement.dataset.testResult = "passed";
} catch (error) {
  results.textContent = `${messages.join("\n")}\nFAIL ${String(error)}`;
  results.dataset.result = "failed";
  document.documentElement.dataset.testResult = "failed";
}
