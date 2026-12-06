import { emit } from "@tauri-apps/api/event";
import { act } from "react";
import { MEDIA_AUDIO_SPECTRUM_EVENT, MEDIA_SESSION_CHANGED_EVENT } from "../../src/features/media/api";
import { STORAGE_KEY } from "../../src/features/appearance/storage";
import { PREVIEW_IDLE_MS } from "../../src/windows/settings/panelPreview";
import type { TourMedia } from "./islandTourMocks";

export async function checkMusicWaveform({ mount, click, settle, check, setMedia, spectrumActive }: {
  mount: () => void;
  click: (selector: string) => Promise<void>;
  settle: (ms: number) => Promise<void>;
  check: (condition: unknown, message: string) => void;
  setMedia: (value: TourMedia) => void;
  spectrumActive: () => boolean;
}) {
  const switchByTitle = (title: string) => [...document.querySelectorAll<HTMLLabelElement>(".settings-row label")]
    .find((label) => label.textContent === title)?.control as HTMLInputElement | undefined;
  const switchForWaveform = () => switchByTitle("仅有播放器时显示波形");
  const waveform = () => document.querySelector<HTMLElement>(".music-wave-button");
  const staticWave = () => waveform()?.classList.contains("music-wave-button--paused") && !spectrumActive();
  const barScales = () => Array.from(waveform()?.querySelectorAll<HTMLElement>(".music-wave-button__bar") ?? [],
    (bar) => Number(bar.style.getPropertyValue("--wave-scale")));
  const kickDuration = () => Number.parseFloat(waveform()?.querySelectorAll<HTMLElement>(".music-wave-button__bar")[2]
    ?.style.getPropertyValue("--wave-duration") ?? "");
  const emitFrame = (spectrum: number[]) => act(async () => emit(MEDIA_AUDIO_SPECTRUM_EVENT, spectrum));
  const setPlayback = async (value: TourMedia) => {
    await act(async () => {
      setMedia(value);
      await emit(MEDIA_SESSION_CHANGED_EVENT);
    });
    await settle(400);
  };

  setMedia("none");
  await act(async () => mount());
  check(staticWave(), "开关默认关闭，无播放器时显示静止波形");
  await setPlayback("audioOnly");
  check(staticWave(), "没有播放器时，系统提示音不启动波形动效");
  await click(".island__open-button");
  await click(".island-settings-button");
  await click(".settings-sidebar__item[data-category='music']");
  check(switchForWaveform()?.checked === false, "没有播放器时仍可使用「仅有播放器时显示波形」开关");
  await act(async () => switchForWaveform()!.click());
  await settle(400);
  check(document.querySelector(".island--collapsed") && !waveform(), "打开开关后在收起岛上预览无播放器时的隐藏效果");
  await settle(PREVIEW_IDLE_MS);
  check(document.querySelector(".island--expanded") && switchForWaveform()?.checked, "预览后恢复原音乐设置页并保留开关值");
  await click(".island__collapse-target");
  await setPlayback("playing");
  check(waveform()?.classList.contains("music-wave-button--playing") && spectrumActive(), "播放时显示波形并开始采集真实频段");
  await emitFrame([0.12, 0.2, 1, 0.15, 0.08]);
  const hit = barScales();
  const attack = kickDuration();
  await emitFrame([0.12, 0.2, 0.14, 0.15, 0.08]);
  const rest = barScales();
  check(hit[2] > 1.6 && hit[2] <= 1.9 && rest[2] < 0.8, "鼓点把中心音柱抬高到 20 像素以上并随信号回落");
  check(attack > 30 && kickDuration() > attack * 2, "鼓点迅速抬升，回落更缓");
  check(hit.length === 5 && hit.every((scale, index) => index === 2 || scale === rest[index]), "仅低频变化时其他四柱保持各自高度");
  await emitFrame([0.12, 0.2, 0.14, 0.15, 0.45]);
  const treble = barScales();
  check(treble[4] - rest[4] > 0.25 && treble.slice(0, 4).every((scale, index) => scale === rest[index]), "仅高频变化时只有最右柱响应");
  await emitFrame([0.12, 0.2, 0.14, 0.15, 0.45]);
  check(barScales().every((scale, index) => scale === treble[index]), "连续收到相同频谱时柱高保持稳定");
  await emitFrame([0, 0, 0, 0, 0]);
  check(barScales().every((scale) => scale === 0.18), "静音帧让五根音柱回到最低高度");
  await setPlayback("paused");
  await emitFrame([0.3, 0.4, 1, 0.5, 0.3]);
  check(waveform()?.classList.contains("music-wave-button--paused") && !spectrumActive() && barScales().every((scale) => scale === 0),
    "暂停后保留静止波形并忽略迟到的频谱帧");
  const heights = Array.from(waveform()!.querySelectorAll(".music-wave-button__bar"),
    (bar) => bar.getBoundingClientRect().height);
  check(heights.length === 5 && heights.every((height) => height > 2 && height < 3 && height === heights[0]),
    "暂停时五根短柱等高齐平");
  await setPlayback("none");
  check(!waveform() && !spectrumActive(), "开关开启时，关闭播放器后移除波形和占位");
  await act(async () => {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    const next = JSON.stringify({ ...stored, musicWaveformPlayingOnly: false });
    localStorage.setItem(STORAGE_KEY, next);
    window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY, newValue: next }));
  });
  check(staticWave(), "从独立设置窗口关闭开关后，空闲波形随偏好立即恢复");
  await setPlayback("playing");

  const translation = () => document.querySelector(".island__text-slot .collapsed-lyric--additional");
  const light = () => document.querySelector(".island__agent-light")!;
  const isBeforeLight = (element: Element) => Boolean(element.closest(".island__text-slot")!
    .compareDocumentPosition(light()) & Node.DOCUMENT_POSITION_FOLLOWING);
  const openAppearance = async () => {
    await click(".island__open-button");
    await click(".island-settings-button");
    await click(".settings-sidebar__item[data-category='appearance']");
  };
  check(!translation(), "收起态默认只显示原文");
  await openAppearance();
  await act(async () => switchByTitle("收起态附加歌词")!.click());
  await click(".island__collapse-target");
  check(translation()?.textContent === "示例翻译" && !isBeforeLight(translation()!), "翻译显示在真实岛的文字位内");
  await openAppearance();
  const textSlot = () => document.querySelector<HTMLElement>(".collapsed-layout__island [data-slot='text']")!;
  const moves = [...textSlot().parentElement!.children].indexOf(textSlot());
  for (let move = 0; move < moves; move += 1) {
    await act(async () => { textSlot().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true })); });
  }
  await click(".island__collapse-target");
  check(translation() && isBeforeLight(translation()!), "重排文字位时原文与翻译一同移动");
  await openAppearance();
  await act(async () => switchByTitle("收起态附加歌词")!.click());
  await click(".island__collapse-target");
  check(!translation() && document.querySelector(".island__text-slot .collapsed-lyric"), "在排列面板隐藏翻译不影响原文");
  const styleItem = ".music-page-style-item";
  const toggleStyle = async () => {
    await click(".music-mode-menu > button");
    await click(styleItem);
  };
  const islandHeight = () => document.querySelector(".island")!.getBoundingClientRect().height;
  const styleChoice = () => document.querySelector('[aria-label="音乐页样式"] [aria-pressed="true"]');
  await click(".music-wave-button");
  const before = islandHeight();
  check(!document.querySelector(".music-page-style-button"), "样式切换不再单独占一个按钮");
  await click(".music-mode-menu > button");
  check(document.querySelector(styleItem)?.textContent === "切换到唱片样式", "经典页菜单里提供切换到唱片样式");
  await click(styleItem);
  check(document.querySelector(".music-player--vinyl") && islandHeight() - before > 30,
    "底部切到唱片后，真实岛屿随页面增高");
  await click(".island-settings-button");
  await click(".settings-sidebar__item[data-category='music']");
  check(styleChoice()?.textContent === "唱片", "设置页同步到音乐页底部选择的唱片样式");
  await click(".island__collapse-target");
  await click(".music-wave-button");
  await toggleStyle();
  check(!document.querySelector(".music-player--vinyl") && Math.abs(islandHeight() - before) < 1,
    "从唱片切回经典后，岛屿恢复经典高度");
}
