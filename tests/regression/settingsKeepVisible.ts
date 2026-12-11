import { act } from "react";

export async function checkKeepVisible(panel: Element, check: (condition: unknown, message: string) => void) {
  // The two unseen-message rows stay available even without idle tucking.
  const titles = ["Agent 运行时不贴边", "播放音乐时不贴边", "有未查看的消息时不贴边", "收成线时用呼吸灯提示未查看消息", "待办计时时不贴边"];
  const find = (title: string) => [...panel.querySelectorAll<HTMLInputElement>("input[role=switch]")]
    .find((input) => input.labels?.[0]?.textContent === title)!;
  const toggles = () => titles.map(find).filter(Boolean);
  check(toggles().length === 5 && toggles().every((toggle, index) => toggle.checked === (index === 3)),
    "general: keep-visible switches and unseen hold default off; line breathing defaults on");
  check(toggles().every((toggle) => toggle.closest(".settings-row")?.classList.contains("settings-row--indent")
    && !toggle.closest(".settings-row")?.querySelector(".settings-row__description")), "general: the new rows use the same indented, title-only controls");
  await act(async () => toggles()[1].click());
  const saved = JSON.parse(localStorage.getItem("fly-island-settings")!);
  check(saved.keepVisibleWhileLyrics && !saved.keepVisibleWhileAgentRunning && !saved.keepVisibleWhileTodoRunning
    && !saved.keepVisibleWhileUnseenMessages && saved.breatheTuckedLineForUnseen,
    "general: lyrics switch saves without enabling the other activities");
  const breatheCycle = () => [...panel.querySelectorAll<HTMLElement>(".settings-row")]
    .find((row) => row.querySelector(".settings-row__title")?.textContent === "呼吸灯闪烁周期");
  check(breatheCycle()?.querySelector<HTMLInputElement>("input[type='range']")?.value === "3",
    "general: breathing cycle slider is visible and defaults to 3 s while line breathing is on");
  await act(async () => find(titles[2]).click());
  await act(async () => find(titles[3]).click());
  const messages = JSON.parse(localStorage.getItem("fly-island-settings")!);
  check(messages.keepVisibleWhileUnseenMessages && !messages.breatheTuckedLineForUnseen && !breatheCycle(),
    "general: the two unseen-message choices save independently and hide the cycle slider when off");
  const autoTuck = find("闲置时贴边隐藏");
  check(autoTuck, "general: auto-tuck dependency exists");
  await act(async () => autoTuck.click());
  check(toggles().length === 2 && find(titles[2]).checked && !find(titles[3]).checked,
    "general: only unseen-message choices remain when idle auto-tuck is off");
  await act(async () => autoTuck.click());
  check(toggles()[1].checked, "general: toggling auto-tuck preserves the activity choices");
  const never = find("永远不自动贴边");
  await act(async () => never.click());
  check(find(titles[2]).disabled && !find(titles[3]).disabled, "general: never auto-tuck disables the hold, not the manual line reminder");
  await act(async () => never.click());
  await act(async () => find(titles[2]).click());
  await act(async () => find(titles[3]).click());
}
