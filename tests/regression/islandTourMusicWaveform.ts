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
}
