import { act } from "react";

/** A real collapse click takes over an inline settings preview before it changes navigation. */
export function clickIslandControl(element: HTMLElement) {
  if (element.classList.contains("island__collapse-target")) {
    element.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, buttons: 1 }));
    element.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0, buttons: 0 }));
  }
  element.click();
}

export async function rightClickCollapsedIsland() {
  await act(async () => {
    const island = document.querySelector(".island--collapsed:not(.island--tucked)");
    if (!island) throw new Error("Expected the collapsed island to be out before right-clicking");
    island.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 }));
  });
}

export async function dragIslandFrom(selector: string, ctrlKey = false, clickAfter = false, distance = 20) {
  const target = document.querySelector<HTMLElement>(selector)!;
  // Synthetic pointers cannot be captured by the OS.
  target.setPointerCapture = () => {};
  target.hasPointerCapture = () => false;
  await act(async () => {
    const pointer = { bubbles: true, cancelable: true, pointerId: 9, button: 0, ctrlKey };
    target.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, buttons: 1, clientX: 20 }));
    target.dispatchEvent(new PointerEvent("pointermove", { ...pointer, buttons: 1, clientX: 20 + distance }));
    target.dispatchEvent(new PointerEvent("pointerup", pointer));
    if (clickAfter) target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, ctrlKey }));
  });
}

export async function checkExpandedIslandGestures(
  click: (selector: string) => Promise<void>,
  check: (condition: unknown, message: string) => void,
  drags: readonly Record<string, unknown>[],
) {
  const island = () => document.querySelector(".island")!;
  const wheel = async (selector: string, ctrlKey = false) => {
    let wasHandled = false;
    await act(async () => {
      wasHandled = !document.querySelector(selector)!.dispatchEvent(
        new WheelEvent("wheel", { deltaY: 120, bubbles: true, cancelable: true, ctrlKey }),
      );
    });
    return wasHandled;
  };

  await click(".island__open-button");
  await click(".dot-button--todo");
  check(!await wheel(".island__content") && !await wheel(".island__content", true)
    && !await wheel(".island__header", true) && island().classList.contains("island--todo"),
    "内容区滚轮保留页面滚动，旧配置开启也不会让 Ctrl + 滚轮切页");
  check(await wheel(".island__header") && !island().classList.contains("island--todo"), "展开顶栏的普通滚轮仍可切页");

  const before = drags.length;
  await dragIslandFrom(".island__content");
  check(drags.length === before, "展开内容区直接拖动不会移动小岛");
  await dragIslandFrom(".island__content", true);
  check(drags.length === before + 1 && drags[before]?.withCtrl === true && island().classList.contains("island--expanded"),
    "按住 Ctrl 从展开内容区启动原生拖动，保持展开");
  await click(".dot-button--todo");
  await dragIslandFrom(".dot-button--music", true, true);
  check(drags.length === before + 2 && drags[before + 1]?.withCtrl === true && island().classList.contains("island--todo"),
    "Ctrl 拖动顶栏按钮时移动小岛，松手不会切页");
  await dragIslandFrom(".dot-button--music", true, true, 0);
  check(drags.length === before + 2 && island().classList.contains("island--music"), "Ctrl 点击按钮仍按原逻辑切页");

  await click(".island-settings-button");
  await click(".settings-sidebar__item[data-category='general']");
  const row = [...document.querySelectorAll(".settings-row")].find((item) =>
    item.querySelector(".settings-row__title")?.textContent === "展开时按住 Ctrl 拖动",
  );
  await act(async () => { row!.querySelector<HTMLInputElement>("input[role='switch']")!.click(); });
  await dragIslandFrom(".island__content", true);
  check(drags.length === before + 2, "关闭展开时按住 Ctrl 拖动后，手势不再启动原生拖动");
}
