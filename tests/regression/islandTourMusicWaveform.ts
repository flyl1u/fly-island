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
  const switchForWaveform = () => [...document.querySelectorAll<HTMLLabelElement>(".settings-row label")]
    .find((label) => label.textContent === "仅播放时显示波形")?.control as HTMLInputElement | undefined;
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
  check(!switchForWaveform(), "没有播放器播放时隐藏波形设置");
  await setPlayback("playing");
  const toggle = switchForWaveform();
  check(toggle?.checked === false, "播放时出现波形设置，默认关闭");
  await act(async () => toggle!.click());
  await setPlayback("paused");
  check(!switchForWaveform(), "暂停时波形设置消失");
  await setPlayback("playing");
  check(switchForWaveform()?.checked, "继续播放时恢复已保存的开关状态");
  await click(".island__collapse-target");
  check(waveform(), "开关打开后，当前播放时显示波形");
  await setPlayback("paused");
  check(!waveform(), "暂停播放时，波形和它的位置一起收起");
  await setPlayback("audioOnly");
  check(!waveform(), "仅有系统音频时，波形仍保持隐藏");
  await setPlayback("playing");
  check(waveform(), "继续播放时，波形自动回到折叠岛");
}
