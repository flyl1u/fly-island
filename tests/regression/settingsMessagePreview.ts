import { act } from "react";

export async function checkMessagePreview(panel: Element, check: (value: unknown, text: string) => void) {
  const group = [...panel.querySelectorAll(".settings-group")].find(node => node.querySelector("h2")?.textContent === "岛上通知")!;
  const slider = group.querySelector<HTMLInputElement>("input[type=range]")!;
  check(slider.min === "3" && slider.max === "30" && slider.value === "5", "messages: preview duration defaults to five seconds within 3–30");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(slider, "10");
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  });
  check(JSON.parse(localStorage.getItem("fly-island-settings")!).messagePreviewSeconds === 10
    && group.querySelector("output")?.textContent === "10 秒", "messages: the slider persists ten seconds");
  await act(async () => group.querySelector<HTMLButtonElement>(".settings-slider__reset")!.click());
  check(slider.value === "5" && JSON.parse(localStorage.getItem("fly-island-settings")!).messagePreviewSeconds === 5,
    "messages: resetting restores five seconds");
  const toggle = group.querySelector<HTMLInputElement>("input[role=switch]")!;
  check(!toggle.checked && group.querySelectorAll("input[type=range]").length === 2, "adaptive notices default off with limits hidden");
  await act(async () => toggle.click());
  const limits = [...group.querySelectorAll<HTMLInputElement>("input[type=range]")].slice(1, 4);
  check(limits.map((input) => input.value).join() === "520,180,12", "adaptive notice controls expose default maximum width, height and duration");
  check(JSON.parse(localStorage.getItem("fly-island-settings")!).messageAutoExpand, "adaptive notice switch persists");
  await act(async () => toggle.click());
  const breatheToggle = [...group.querySelectorAll<HTMLInputElement>("input[role=switch]")][1]!;
  const breatheSlider = [...group.querySelectorAll<HTMLInputElement>("input[type=range]")][1]!;
  check(breatheToggle.checked && breatheSlider.min === "0.5" && breatheSlider.max === "6" && breatheSlider.value === "3",
    "messages: unseen-message breathing defaults on at a 3 s cycle");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(breatheSlider, "1.5");
    breatheSlider.dispatchEvent(new Event("input", { bubbles: true }));
  });
  check(JSON.parse(localStorage.getItem("fly-island-settings")!).unseenBreatheSeconds === 1.5,
    "messages: breathing cycle slider persists");
  await act(async () => breatheToggle.click());
  check(group.querySelectorAll("input[type=range]").length === 1 && !JSON.parse(localStorage.getItem("fly-island-settings")!).breatheTuckedLineForUnseen,
    "messages: turning breathing off hides the cycle slider");
  await act(async () => breatheToggle.click());
  await act(async () => group.querySelector<HTMLButtonElement>(".settings-slider__reset")!.click());
}
