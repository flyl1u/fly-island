import { emit } from "@tauri-apps/api/event";
import { act } from "react";
import { MEDIA_SESSION_CHANGED_EVENT } from "../../src/features/media/api";
import type { TourMedia } from "./islandTourMocks";

export async function checkMusicWaveform({ mount, click, settle, check, setMedia }: {
  mount: () => void;
  click: (selector: string) => Promise<void>;
  settle: (ms: number) => Promise<void>;
  check: (condition: unknown, message: string) => void;
  setMedia: (value: TourMedia) => void;
}) {
  const switchByTitle = (title: string) => [...document.querySelectorAll<HTMLLabelElement>(".settings-row label")]
    .find((label) => label.textContent === title)?.control as HTMLInputElement | undefined;
  const switchForWaveform = () => switchByTitle("仅播放时显示波形");
  const waveform = () => document.querySelector(".music-wave-button");
  const setPlayback = async (value: TourMedia) => {
    await act(async () => {
      setMedia(value);
      await emit(MEDIA_SESSION_CHANGED_EVENT);
    });
    await settle(400);
  };

  setMedia("none");
  await act(async () => mount());
  check(waveform(), "旧设置无播放时仍显示音乐波形");
  await click(".island__open-button");
  await click(".island-settings-button");
  await click(".settings-sidebar__item[data-category='music']");
  const toggle = switchForWaveform();
  check(toggle?.checked === false, "没有播放器播放时波形设置仍然可见，默认关闭");
  await act(async () => toggle!.click());
  check(switchForWaveform()?.checked, "无播放会话时可直接切换并保存波形设置");
  await act(async () => switchByTitle("启用音乐控制")!.click());
  check(!switchForWaveform(), "关闭音乐模块时隐藏波形设置");
  await act(async () => switchByTitle("启用音乐控制")!.click());
  check(switchForWaveform()?.checked, "重新开启音乐模块时恢复波形设置及已保存状态");
  await setPlayback("paused");
  check(switchForWaveform()?.checked, "暂停时波形设置保持可见");
  await setPlayback("playing");
  check(switchForWaveform()?.checked, "播放时波形设置保持已保存状态");
  await click(".island__collapse-target");
  check(waveform(), "开关打开后，当前播放时显示波形");
  await setPlayback("paused");
  check(!waveform(), "暂停播放时，波形和它的位置一起收起");
  await setPlayback("audioOnly");
  check(!waveform(), "仅有系统音频时，波形仍保持隐藏");
  await setPlayback("playing");
  check(waveform(), "继续播放时，波形自动回到折叠岛");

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
