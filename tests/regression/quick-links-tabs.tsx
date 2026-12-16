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
localStorage.setItem(QUICK_LINKS_KEY, JSON.stringify([
  { id: "a", name: "甲", url: "https://a.example/", icon: { source: "letter" } },
  { id: "b", name: "乙", url: "https://b.example/", icon: { source: "letter" } },
]));
localStorage.removeItem(QUICK_LINKS_TABS_KEY);
localStorage.removeItem(QUICK_LINKS_ACTIVE_TAB_KEY);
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
        <div className="quick-links-settings-test"><QuickLinksSettingsGroup /></div>
        <div className="quick-links-island-test"><QuickLinksIslandPanel /></div>
      </I18nProvider>
    </StrictMode>
  );
}

type SavedLink = { id: string; name: string; tab?: string };
type SavedTab = { id: string; name: string };
const savedLinks = (): SavedLink[] => JSON.parse(localStorage.getItem(QUICK_LINKS_KEY) ?? "[]") as SavedLink[];
const savedTabs = (): SavedTab[] => JSON.parse(localStorage.getItem(QUICK_LINKS_TABS_KEY) ?? "[]") as SavedTab[];
const island = () => document.querySelector<HTMLElement>(".quick-links-island-test")!;
const settings = () => document.querySelector<HTMLElement>(".quick-links-settings-test")!;
const tabsIn = (scope: HTMLElement) => [...scope.querySelectorAll<HTMLButtonElement>(".quick-links-tab")];
const addButton = (scope: HTMLElement) => scope.querySelector<HTMLButtonElement>(".quick-links-tabs__add")!;
const tileIds = (scope: HTMLElement) => [...scope.querySelectorAll<HTMLElement>(".quick-links-tile")]
  .map((item) => item.dataset.quickLinkId);
const pillsCenterX = (scope: HTMLElement) => {
  const rects = tabsIn(scope).map((tab) => tab.getBoundingClientRect());
  return (Math.min(...rects.map((rect) => rect.left)) + Math.max(...rects.map((rect) => rect.right))) / 2;
};
const bodyCenterX = () => {
  const rect = island().querySelector(".quick-links-island__grid, .quick-links-island__empty")!.getBoundingClientRect();
  return rect.left + rect.width / 2;
};
const centerOf = (element: Element) => {
  const rect = element.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
};
const pointerEvent = async (target: Element, type: string, pointerId: number, x: number, y: number) => {
  await act(async () => {
    target.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId, button: 0, buttons: 1, pointerType: "mouse", clientX: x, clientY: y,
    }));
  });
};
const dblclick = async (element: Element) => {
  await act(async () => { element.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true })); });
};
const click = async (element: Element) => { await act(async () => { (element as HTMLElement).click(); }); };
const wait = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const setInput = async (input: HTMLInputElement, value: string) => {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

async function run() {
  await act(async () => root.render(<Page />));
  check(tabsIn(island()).length === 1 && tabsIn(island())[0].textContent === "常用"
    && tabsIn(island())[0].getAttribute("aria-selected") === "true" && !addButton(island()).disabled,
  "岛页面默认一个“常用”标签页，后方有可用的加号");
  check(tabsIn(settings()).length === 1, "设置页同步显示同一个默认标签页");
  check(Math.abs(pillsCenterX(island()) - bodyCenterX()) < 0.75,
    "只有一个标签页时，胶囊标签整体相对图标水平居中");
  const gridRect = island().querySelector(".quick-links-island__grid")!.getBoundingClientRect();
  const barRect = island().querySelector(".quick-links-tabs")!.getBoundingClientRect();
  check(barRect.top >= gridRect.bottom - 0.5
    && Math.abs((barRect.left + barRect.width / 2) - (gridRect.left + gridRect.width / 2)) < 2,
  "标签按钮位于图标正下方并水平居中");

  await click(addButton(island()));
  const afterFirstAdd = savedTabs();
  check(tabsIn(island()).length === 2 && tabsIn(island())[1].textContent === "分组 2"
    && tabsIn(island())[1].getAttribute("aria-selected") === "true",
  "点加号新增标签页并自动切换到新标签页");
  check(localStorage.getItem(QUICK_LINKS_ACTIVE_TAB_KEY) === afterFirstAdd[1].id,
    "当前标签页会持久化");
  check(island().querySelector(".quick-links-island__grid") === null
    && island().querySelector(".quick-links-island__empty") !== null,
  "新标签页为空时显示空状态，原标签页的图标不混入");
  const emptyRect = island().querySelector(".quick-links-island__empty")!.getBoundingClientRect();
  check(Math.abs(emptyRect.height - 66) < 1,
    "空白标签页保持一行图标的高度（66，与出行页一致）");
  check(tabsIn(settings()).length === 2 && tabsIn(settings())[1].getAttribute("aria-selected") === "true",
    "设置页跟随当前标签页");
  check(Math.abs(pillsCenterX(island()) - bodyCenterX()) < 0.75,
    "有两个标签页时，整体仍相对图标水平居中");

  await click(addButton(island()));
  await click(addButton(island()));
  await click(addButton(island()));
  await click(addButton(island()));
  check(tabsIn(island()).length === 6 && savedTabs().length === 6 && addButton(island()).disabled,
  "最多支持 6 个标签页，达到上限后加号禁用");
  await click(addButton(island()));
  check(savedTabs().length === 6, "禁用后的加号不能再增加标签页");
  const colors = tabsIn(island()).map((tab) => tab.style.getPropertyValue("--quick-links-tab-color"));
  check(new Set(colors).size === 6 && colors.every((color) => /^#[0-9a-f]{6}$/i.test(color)),
    "六个标签页各使用一种不同的柔和颜色");
  check(Math.abs(pillsCenterX(island()) - bodyCenterX()) < 0.75,
    "六个标签页时，整体仍相对图标水平居中（右侧加号不使标签偏移）");

  await click(tabsIn(island())[1]);
  check(tabsIn(island())[1].getAttribute("aria-selected") === "true" && tileIds(island()).length === 0,
  "点击标签可切换到对应标签页，各页图标互相独立");
  const renameInput = settings().querySelector<HTMLInputElement>('input[aria-label="当前标签页名称"]')!;
  await setInput(renameInput, "购物");
  check(tabsIn(island())[1].textContent === "购物" && savedTabs()[1].name === "购物",
    "在设置里重命名标签页后岛上胶囊文字同步更新");
  const addName = settings().querySelector<HTMLInputElement>('input[aria-label="名称"]')!;
  const addUrl = settings().querySelector<HTMLInputElement>('input[aria-label="网址"]')!;
  const linkAddButton = [...settings().querySelectorAll<HTMLButtonElement>(".quick-links-add__button")].pop()!;
  await setInput(addName, "购物站");
  await setInput(addUrl, "shop.example");
  await click(linkAddButton);
  const created = savedLinks().find((link) => link.name === "购物站");
  check(created?.tab === savedTabs()[1].id && tileIds(island()).length === 1
    && tileIds(island())[0] === created.id,
  "设置页新增的网址归入当前标签页并在岛上显示");
  await setInput(addName, "第二站");
  await setInput(addUrl, "two.example");
  await click(linkAddButton);
  const second = savedLinks().find((link) => link.name === "第二站");
  check(second?.tab === savedTabs()[1].id && tileIds(island()).join() === `${created!.id},${second!.id}`,
    "同一标签页可继续添加多个网址");
  await wait(10);
  check(savedLinks().find((link) => link.id === created!.id)?.tab === savedTabs()[1].id,
    "图标后台更新后仍留在原标签页");

  // Arrow-key reorder on the active tab stays inside that tab.
  const firstRowHandle = settings().querySelector<HTMLButtonElement>(
    `[data-quick-link-row="${created!.id}"] .quick-links-row__grip`)!;
  await act(async () => {
    firstRowHandle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
  });
  check(savedLinks().map((link) => link.id).join() === ["a", "b", second!.id, created!.id].join()
    && tileIds(island()).join() === `${second!.id},${created!.id}`,
  "标签页内调整顺序不会打乱其他标签页的图标");
  await click(tabsIn(island())[0]);
  check(tileIds(island()).join() === "a,b" && tabsIn(island())[0].getAttribute("aria-selected") === "true",
    "切回第一个标签页仍只显示原有图标");

  await click(tabsIn(island())[1]);
  const deleteTab = [...settings().querySelectorAll<HTMLButtonElement>(".settings-link-button--danger")]
    .find((button) => button.textContent === "删除当前标签页")!;
  check(Boolean(deleteTab), "非首个标签页可在设置里删除");
  await click(deleteTab);
  const remaining = savedTabs();
  check(remaining.length === 5 && remaining[0].id === "default" && !remaining.some((tab) => tab.name === "购物"),
    "删除标签页后只剩五个，首个标签页保留");
  check(savedLinks().every((link) => link.tab === remaining[0].id)
    && localStorage.getItem(QUICK_LINKS_ACTIVE_TAB_KEY) === remaining[0].id,
  "被删标签页的网址移到第一个标签页，当前标签页回到第一个");
  check(tileIds(island()).join() === ["a", "b", second!.id, created!.id].join()
    && tileIds(island()).length === 4,
  "删除后第一个标签页显示原有与被迁移的全部图标");

  // Inline rename: double-click a pill; Enter or leaving the field saves, Escape cancels.
  await dblclick(tabsIn(island())[0]);
  const nameInput = island().querySelector<HTMLInputElement>(".quick-links-tab__input");
  check(nameInput !== null && document.activeElement === nameInput && nameInput.maxLength === 4,
    "双击分组标签出现内联名称输入框并聚焦，名称最长 4 个字");
  if (nameInput) {
    await setInput(nameInput, "工作");
    await act(async () => {
      nameInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    });
  }
  check(savedTabs()[0].name === "工作" && tabsIn(island())[0].textContent === "工作"
    && island().querySelector(".quick-links-tab__input") === null,
  "输入名称后按回车保存并退出编辑");

  await dblclick(tabsIn(island())[1]);
  const blurInput = island().querySelector<HTMLInputElement>(".quick-links-tab__input");
  if (blurInput) {
    await setInput(blurInput, "临时");
    await act(async () => { blurInput.blur(); });
  }
  check(savedTabs()[1].name === "临时" && tabsIn(island())[1].textContent === "临时"
    && island().querySelector(".quick-links-tab__input") === null,
  "点击空白处（输入框失焦）也会保存标签页名称");

  await dblclick(tabsIn(island())[1]);
  const escInput = island().querySelector<HTMLInputElement>(".quick-links-tab__input");
  if (escInput) {
    await setInput(escInput, "作废");
    await act(async () => {
      escInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
  }
  check(savedTabs()[1].name === "临时" && tabsIn(island())[1].textContent === "临时"
    && island().querySelector(".quick-links-tab__input") === null,
  "按 Esc 取消改名并保留原名称");

  await dblclick(tabsIn(island())[0]);
  const clearInput = island().querySelector<HTMLInputElement>(".quick-links-tab__input");
  if (clearInput) {
    await setInput(clearInput, "");
    await act(async () => { clearInput.blur(); });
  }
  check(savedTabs()[0].name === "" && tabsIn(island())[0].textContent === "常用",
    "清空名称保存后回退显示默认标签名");

  // Drag a tile onto another group pill: the ghost shrinks, release files it into that tab.
  await click(island().querySelector<HTMLButtonElement>(".quick-links-island__lock")!);
  const dragTile = island().querySelector<HTMLElement>('[data-quick-link-id="a"] .quick-links-tile__icon')!;
  const from = centerOf(dragTile);
  const targetTab = tabsIn(island())[1];
  const tabCenter = centerOf(targetTab);
  await pointerEvent(dragTile, "pointerdown", 31, from.x, from.y);
  await pointerEvent(dragTile, "pointermove", 31, tabCenter.x, tabCenter.y);
  const dropGhost = document.querySelector<HTMLElement>(".quick-links-island__drag-ghost");
  check(dropGhost?.classList.contains("quick-links-island__drag-ghost--over-tab") === true
    && targetTab.classList.contains("quick-links-tab--drop-target")
    && savedLinks().find((link) => link.id === "a")?.tab === remaining[0].id,
  "拖到分组标签上时浮层缩小、目标标签高亮，松手前尚未移动");
  await pointerEvent(dragTile, "pointerup", 31, tabCenter.x, tabCenter.y);
  await wait(10);
  check(document.querySelector(".quick-links-island__drag-ghost") === null
    && savedLinks().find((link) => link.id === "a")?.tab === remaining[1].id
    && !tileIds(island()).includes("a")
    && tabsIn(island())[0].getAttribute("aria-selected") === "true",
  "松手后图标消失并已移入目标标签组，当前标签页保持不变");
  await click(tabsIn(island())[1]);
  check(tileIds(island()).join() === "a", "切到目标标签页能看到刚放入的图标");
  check(opened.length === 0, "拖到标签松手不会误打开网址");

  // Hovering the current tab's own pill is not a drop target and must not reorder under it.
  await click(tabsIn(island())[0]);
  const beforeOrder = savedLinks().map((link) => link.id).join();
  const beforeTiles = tileIds(island()).join();
  const dragB = island().querySelector<HTMLElement>('[data-quick-link-id="b"] .quick-links-tile__icon')!;
  const fromB = centerOf(dragB);
  const ownTabCenter = centerOf(tabsIn(island())[0]);
  await pointerEvent(dragB, "pointerdown", 32, fromB.x, fromB.y);
  await pointerEvent(dragB, "pointermove", 32, ownTabCenter.x, ownTabCenter.y);
  const ownGhost = document.querySelector<HTMLElement>(".quick-links-island__drag-ghost");
  check(ownGhost !== null && !ownGhost.classList.contains("quick-links-island__drag-ghost--over-tab")
    && !tabsIn(island())[0].classList.contains("quick-links-tab--drop-target"),
  "拖过当前标签页自己的胶囊不会缩小或高亮");
  await pointerEvent(dragB, "pointerup", 32, ownTabCenter.x, ownTabCenter.y);
  await wait(10);
  check(savedLinks().map((link) => link.id).join() === beforeOrder
    && tileIds(island()).join() === beforeTiles,
  "落在当前标签胶囊上不会改变图标顺序或所属标签页");

  document.getElementById("results")!.textContent = messages.join("\n");
  document.documentElement.dataset.testResult = messages.some((line) => line.startsWith("FAIL")) ? "failed" : "passed";
}
void run().catch((error: unknown) => {
  document.getElementById("results")!.textContent = `${messages.join("\n")}\nFAIL ${String(error)}`;
  document.documentElement.dataset.testResult = "failed";
});
