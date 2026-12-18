import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { act, StrictMode } from "react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import { QuickLinksIslandPanel } from "../../src/features/quick-links/QuickLinksIslandPanel";
import { QuickLinksSettingsGroup } from "../../src/features/quick-links/QuickLinksSettingsGroup";
import {
  QUICK_LINKS_ACTIVE_TAB_KEY, QUICK_LINKS_KEY, QUICK_LINKS_ORDER_UNLOCKED_KEY, QUICK_LINKS_TABS_KEY,
} from "../../src/features/quick-links/storage";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
localStorage.setItem(LOCALE_STORAGE_KEY, "zh-CN");
const seeded = [
  { id: "a", name: "甲", url: "https://a.example/", icon: { source: "letter" }, color: "#5fa8e8" },
  { id: "b", name: "乙", url: "https://b.example/", icon: { source: "letter" }, color: "#54b56b" },
  { id: "c", name: "丙", url: "https://c.example/", icon: { source: "letter" }, color: "#ff8a3d" },
];
localStorage.setItem(QUICK_LINKS_KEY, JSON.stringify(seeded));
localStorage.setItem(QUICK_LINKS_TABS_KEY, JSON.stringify([{ id: "default", name: "" }, { id: "second", name: "第二" }]));
localStorage.setItem(QUICK_LINKS_ACTIVE_TAB_KEY, "default");
localStorage.removeItem(QUICK_LINKS_ORDER_UNLOCKED_KEY);

const opened: string[] = [];
mockIPC((command, payload) => {
  if (command === "plugin:opener|open_url") {
    opened.push(String((payload as { url?: unknown }).url ?? ""));
    return null;
  }
  return null;
});

const messages: string[] = [];
const check = (ok: boolean, label: string) => { messages.push(`${ok ? "PASS" : "FAIL"} ${label}`); };
const fixture = document.getElementById("fixture")!;
const root = createRoot(fixture);

function Page() {
  return (
    <StrictMode>
      <I18nProvider>
        <div className="quick-links-settings-test">
          <QuickLinksSettingsGroup />
        </div>
        {/* Production wraps the panel in a transformed, scaled layer; the fixed ghost must ignore it. */}
        <div className="quick-links-island-test" style={{ transform: "scale(0.9)", transformOrigin: "top left" }}>
          <QuickLinksIslandPanel />
        </div>
      </I18nProvider>
    </StrictMode>
  );
}

const savedIds = () => (JSON.parse(localStorage.getItem(QUICK_LINKS_KEY) ?? "[]") as { id: string }[]).map((item) => item.id);
const tileIds = () => [...document.querySelectorAll<HTMLElement>(".quick-links-island__grid [data-quick-link-id]")]
  .map((item) => item.dataset.quickLinkId!);
const rowIds = () => [...document.querySelectorAll<HTMLElement>("[data-quick-link-row]")]
  .map((item) => item.dataset.quickLinkRow!);
const center = (element: Element) => {
  const rect = element.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
};
const pointer = async (target: Element, type: string, pointerId: number, x: number, y: number) => {
  await act(async () => {
    target.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId, button: 0, buttons: 1, pointerType: "mouse", clientX: x, clientY: y,
    }));
  });
};
const wait = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const tile = (id: string) => document.querySelector<HTMLElement>(`[data-quick-link-id="${id}"] .quick-links-tile__icon`)!;

async function run() {
  await act(async () => root.render(<Page />));
  const lock = () => document.querySelector<HTMLButtonElement>(".quick-links-island__lock")!;
  check(savedIds().join() === "a,b,c" && tileIds().join() === "a,b,c" && rowIds().join() === "a,b,c",
    "初始顺序在设置页和岛上一致");
  check(lock().getAttribute("aria-pressed") === "false" && !lock().classList.contains("quick-links-island__lock--open"),
    "岛上的排序锁默认关闭");

  // Locked: a long press and drag over another tile must not reorder or open the link.
  const before = center(tile("a"));
  await pointer(tile("a"), "pointerdown", 11, before.x, before.y);
  await wait(480);
  const overC = center(document.querySelector<HTMLElement>('[data-quick-link-id="c"]')!);
  await pointer(tile("a"), "pointermove", 11, overC.x, overC.y);
  await pointer(tile("a"), "pointerup", 11, overC.x, overC.y);
  check(savedIds().join() === "a,b,c" && tileIds().join() === "a,b,c" && opened.length === 0,
    "上锁时按住拖动不会调整顺序，也不会打开网址");

  // Open the lock, then hold and drag the first tile onto the third.
  await act(async () => lock().click());
  check(lock().getAttribute("aria-pressed") === "true"
    && lock().classList.contains("quick-links-island__lock--open")
    && localStorage.getItem(QUICK_LINKS_ORDER_UNLOCKED_KEY) === "true",
  "打开锁会记住状态并高亮");
  check(document.querySelector(".quick-links-island__hint")?.textContent?.includes("长按图标拖动排序") === true,
    "开锁后提示改为长按拖动排序");
  // A mouse drag starts as soon as it moves past the threshold, without waiting for the hold.
  const quickStart = center(tile("a"));
  await pointer(tile("a"), "pointerdown", 14, quickStart.x, quickStart.y);
  await pointer(tile("a"), "pointermove", 14, quickStart.x + 12, quickStart.y);
  const quickGhost = document.querySelector<HTMLElement>(".quick-links-island__drag-ghost");
  check(quickGhost !== null && quickGhost.style.transform.includes("translate3d(")
    && document.querySelector('[data-quick-link-id="a"]')?.classList.contains("quick-links-tile--dragging") === true,
  "鼠标移动超过阈值立即开始拖动并出现跟随指针的浮层");
  check(quickGhost?.parentElement === document.body,
    "拖动浮层挂在页面顶层，不受岛屿面板 transform 缩放影响");
  if (quickGhost) {
    const ghostRect = quickGhost.getBoundingClientRect();
    // Pressed at the icon's centre: the 72px ghost's 56px icon stays centred under the pointer.
    check(Math.abs(ghostRect.left + 36 - (quickStart.x + 12)) < 1.5
      && Math.abs(ghostRect.top + 28 - quickStart.y) < 1.5,
    "浮层图标正对鼠标指针，不会偏移");
    const bubble = quickGhost.querySelector<HTMLElement>(".quick-links-island__drag-ghost-icon");
    const bubbleRect = bubble?.getBoundingClientRect();
    check(bubbleRect !== undefined && Math.abs(bubbleRect.width - bubbleRect.height) < 0.5
      && Math.abs(bubbleRect.width - 56) < 0.5
      && getComputedStyle(bubble!).borderRadius === "50%",
    "岛上拖动浮层是等宽等高的圆形玻璃球");
  }
  await pointer(tile("a"), "pointerup", 14, quickStart.x + 12, quickStart.y);
  await wait(10);
  check(document.querySelector(".quick-links-island__drag-ghost") === null && savedIds().join() === "a,b,c",
    "原地小幅拖动不改顺序，松开后浮层消失");
  const fromA = center(tile("a"));
  await pointer(tile("a"), "pointerdown", 12, fromA.x, fromA.y);
  await wait(480);
  check(document.querySelector('[data-quick-link-id="a"]')?.classList.contains("quick-links-tile--dragging") === true,
    "长按图标进入拖动状态");
  const ghostBefore = document.querySelector<HTMLElement>(".quick-links-island__drag-ghost")?.style.transform ?? "";
  const overC2 = center(document.querySelector<HTMLElement>('[data-quick-link-id="c"]')!);
  await pointer(tile("a"), "pointermove", 12, overC2.x, overC2.y);
  const ghostAfter = document.querySelector<HTMLElement>(".quick-links-island__drag-ghost")?.style.transform ?? "";
  check(ghostBefore !== "" && ghostAfter !== "" && ghostBefore !== ghostAfter,
    "拖动时浮层跟随指针移动");
  check(savedIds().join() === "b,c,a" && tileIds().join() === "b,c,a" && rowIds().join() === "b,c,a",
    "拖到另一个图标上即调整顺序，设置页同步");
  const dodging = [...document.querySelectorAll<HTMLElement>(".quick-links-island__grid .quick-links-tile")]
    .filter((item) => item.getAnimations().length > 0).length;
  check(dodging >= 2, "图标换位时播放避让滑动动画");
  await wait(230);
  // The click that ends a drag arrives right after pointerup, before the swallow flag clears.
  await act(async () => {
    tile("a").dispatchEvent(new PointerEvent("pointerup", {
      bubbles: true, cancelable: true, pointerId: 12, button: 0, pointerType: "mouse", clientX: overC2.x, clientY: overC2.y,
    }));
    tile("a").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  check(opened.length === 0, "拖动结束的点击不会误打开网址");
  await wait(10);
  await act(async () => tile("b").click());
  check(opened.length === 1 && opened[0] === "https://b.example/", "开锁后普通点击仍可打开网址且保持顺序");

  // Lock again: drag is refused, state remembers locked.
  await act(async () => lock().click());
  check(lock().getAttribute("aria-pressed") === "false" && localStorage.getItem(QUICK_LINKS_ORDER_UNLOCKED_KEY) === "false",
    "重新上锁会关闭拖动并记住状态");
  const fromB = center(tile("b"));
  await pointer(tile("b"), "pointerdown", 13, fromB.x, fromB.y);
  await wait(480);
  const overA = center(document.querySelector<HTMLElement>('[data-quick-link-id="a"]')!);
  await pointer(tile("b"), "pointermove", 13, overA.x, overA.y);
  await pointer(tile("b"), "pointerup", 13, overA.x, overA.y);
  check(savedIds().join() === "b,c,a" && tileIds().join() === "b,c,a", "再次上锁后无法调整图标顺序");

  // Settings rows: drag the first row's handle below the third row's midpoint.
  const handle = document.querySelector<HTMLButtonElement>('[data-quick-link-row="b"] .quick-links-row__grip')!;
  const start = center(handle);
  await pointer(handle, "pointerdown", 21, start.x, start.y);
  check(document.querySelector('[data-quick-link-row="b"]')?.classList.contains("quick-links-row--dragging") === true,
    "设置页按住手柄进入拖动状态");
  const rowGhost = document.querySelector<HTMLElement>(".quick-links-row__ghost");
  check(rowGhost !== null, "设置页拖动时显示跟随指针的浮层");
  if (rowGhost) {
    const ghostBox = rowGhost.getBoundingClientRect();
    check(Math.abs(ghostBox.width - 44) < 0.5 && Math.abs(ghostBox.height - 44) < 0.5
      && Math.abs(ghostBox.width - ghostBox.height) < 0.5
      && getComputedStyle(rowGhost).borderRadius === "50%"
      && rowGhost.querySelector(".quick-links-row__ghost-name") === null,
    "设置页拖动浮层为标准圆形（44×44），只显示图标");
  }
  const thirdRow = document.querySelector<HTMLElement>('[data-quick-link-row="a"]')!;
  const third = thirdRow.getBoundingClientRect();
  await pointer(handle, "pointermove", 21, start.x, third.bottom - 2);
  check(savedIds().join() === "c,a,b" && rowIds().join() === "c,a,b" && tileIds().join() === "c,a,b",
    "设置页拖动手柄可调整顺序，岛上同步");
  await pointer(handle, "pointerup", 21, start.x, third.bottom - 2);
  check(document.querySelector('[data-quick-link-row="b"]')?.classList.contains("quick-links-row--dragging") === false
    && document.querySelector(".quick-links-row__ghost") === null,
  "松开后结束拖动状态并收起浮层");

  // Keyboard reorder on the handle moves the row down one step.
  const firstHandle = document.querySelector<HTMLButtonElement>('[data-quick-link-row="c"] .quick-links-row__grip')!;
  await act(async () => {
    firstHandle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
  });
  check(savedIds().join() === "a,c,b" && rowIds().join() === "a,c,b", "手柄聚焦后按上下方向键也能调整顺序");

  // Settings rows can also be dragged onto a tab pill to file the link into that group.
  const storedLinks = () => JSON.parse(localStorage.getItem(QUICK_LINKS_KEY) ?? "[]") as { id: string; tab?: string }[];
  const tabPill = (id: string) => [...document.querySelectorAll<HTMLElement>(
    `.quick-links-settings-test [data-quick-link-tab-id="${id}"]`,
  )][0];
  const rowHandle = (id: string) => document.querySelector<HTMLButtonElement>(
    `[data-quick-link-row="${id}"] .quick-links-row__grip`,
  )!;
  const secondTab = tabPill("second");
  const overSecond = center(secondTab);
  await pointer(rowHandle("a"), "pointerdown", 31, center(rowHandle("a")).x, center(rowHandle("a")).y);
  await pointer(rowHandle("a"), "pointermove", 31, overSecond.x, overSecond.y);
  const shrinkGhost = document.querySelector<HTMLElement>(".quick-links-row__ghost");
  const shrinkBox = shrinkGhost?.getBoundingClientRect();
  check(tabPill("second").classList.contains("quick-links-tab--drop-target")
    && shrinkGhost?.classList.contains("quick-links-row__ghost--over-tab") === true
    && shrinkBox !== undefined && Math.abs(shrinkBox.width - shrinkBox.height) < 0.5
    && storedLinks().find((item) => item.id === "a")?.tab !== "second"
    && rowIds().join() === "a,c,b",
  "设置页拖网址经过标签时标签高亮、浮层缩成圆形，尚未松手不移动");
  await pointer(rowHandle("a"), "pointerup", 31, overSecond.x, overSecond.y);
  await wait(20);
  check(storedLinks().find((item) => item.id === "a")?.tab === "second"
    && rowIds().join() === "c,b"
    && !tabPill("second").classList.contains("quick-links-tab--drop-target")
    && document.querySelector(".quick-links-row__ghost") === null,
  "松手后网址移入对应标签，当前列表收起该行且标签高亮结束");
  const activeTab = tabPill("default");
  const overActive = center(activeTab);
  const cStart = center(rowHandle("c"));
  await pointer(rowHandle("c"), "pointerdown", 32, cStart.x, cStart.y);
  await pointer(rowHandle("c"), "pointermove", 32, overActive.x, overActive.y);
  const activeGhost = document.querySelector<HTMLElement>(".quick-links-row__ghost");
  check(!tabPill("default").classList.contains("quick-links-tab--drop-target")
    && activeGhost?.classList.contains("quick-links-row__ghost--over-tab") !== true,
  "悬停在当前标签上不高亮，不作为投放目标");
  await pointer(rowHandle("c"), "pointerup", 32, overActive.x, overActive.y);
  check(rowIds().join() === "c,b" && storedLinks().find((item) => item.id === "c")?.tab !== "second",
    "在当前标签上松手不移动网址也不改变顺序");
  await act(async () => { tabPill("second").click(); });
  check(rowIds().join() === "a" && tileIds().join() === "a",
    "切换到目标标签后，设置页与岛上都能看到移入的网址");

  // A cancelled pointer gesture rolls back: hovering a pill alone must not file the row.
  await act(async () => { tabPill("default").click(); });
  const cancelStart = center(rowHandle("b"));
  const cancelTab = tabPill("second");
  const cancelOver = center(cancelTab);
  await pointer(rowHandle("b"), "pointerdown", 33, cancelStart.x, cancelStart.y);
  await pointer(rowHandle("b"), "pointermove", 33, cancelOver.x, cancelOver.y);
  check(cancelTab.classList.contains("quick-links-tab--drop-target")
    && storedLinks().find((item) => item.id === "b")?.tab !== "second",
  "设置页拖到另一分组胶囊上时高亮目标但尚未提交");
  await pointer(rowHandle("b"), "pointercancel", 33, cancelOver.x, cancelOver.y);
  await wait(20);
  check(storedLinks().find((item) => item.id === "b")?.tab !== "second"
    && rowIds().join() === "c,b"
    && !cancelTab.classList.contains("quick-links-tab--drop-target")
    && document.querySelector(".quick-links-row__ghost") === null,
  "设置行拖拽触发 pointercancel 时只回滚状态，不会误把网址移入分组");

  document.getElementById("results")!.textContent = messages.join("\n");
  document.documentElement.dataset.testResult = messages.some((line) => line.startsWith("FAIL")) ? "failed" : "passed";
}
void run().catch((error: unknown) => {
  document.getElementById("results")!.textContent = `${messages.join("\n")}\nFAIL ${String(error)}`;
  document.documentElement.dataset.testResult = "failed";
});
