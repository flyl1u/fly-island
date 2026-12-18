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
const makeLink = (id: string, tab: string) => ({
  id, name: id, url: `https://${id}.example/`, icon: { source: "letter" }, color: "#5fa8e8", tab,
});
// 28 links at first: two on the default tab, 26 on a full tab, and one empty tab.
localStorage.setItem(QUICK_LINKS_KEY, JSON.stringify([
  makeLink("a", "default"),
  makeLink("b", "default"),
  ...Array.from({ length: 26 }, (_, index) => makeLink(`full-${index}`, "full")),
]));
localStorage.setItem(QUICK_LINKS_TABS_KEY, JSON.stringify([
  { id: "default", name: "常用" }, { id: "empty", name: "空页" }, { id: "full", name: "满页" },
]));
localStorage.setItem(QUICK_LINKS_ACTIVE_TAB_KEY, "default");
localStorage.removeItem(QUICK_LINKS_ORDER_UNLOCKED_KEY);
mockIPC(() => null);

type SavedLink = {
  id: string; name: string; url: string; tab?: string;
  icon: { source: string; value?: string }; color?: string;
};
const savedLinks = (): SavedLink[] => JSON.parse(localStorage.getItem(QUICK_LINKS_KEY) ?? "[]") as SavedLink[];
const lastSaved = (): SavedLink => { const list = savedLinks(); return list[list.length - 1]!; };
const island = () => document.querySelector<HTMLElement>(".quick-links-island-test")!;
const settings = () => document.querySelector<HTMLElement>(".quick-links-settings-test")!;
const settingsAdd = () => {
  const nameInput = settings().querySelector<HTMLInputElement>('input[aria-label="名称"]')!;
  const urlInput = settings().querySelector<HTMLInputElement>('input[aria-label="网址"]')!;
  const button = urlInput.closest(".quick-links-add")!.querySelector<HTMLButtonElement>(".quick-links-add__button")!;
  return { nameInput, urlInput, button };
};
const addButton = () => island().querySelector<HTMLButtonElement>(".quick-links-island__add")!;
const tileIds = () => [...island().querySelectorAll<HTMLElement>(".quick-links-tile")]
  .map((item) => item.dataset.quickLinkId);
const tabsIn = () => [...island().querySelectorAll<HTMLButtonElement>(".quick-links-tab")];
const editorInputs = () => [...island().querySelectorAll<HTMLInputElement>(".quick-links-editor__field input")];
const saveButton = () => island().querySelector<HTMLButtonElement>(".quick-links-editor__save")!;
const click = async (element: Element) => { await act(async () => { (element as HTMLElement).click(); }); };
const setInput = async (input: HTMLInputElement, value: string) => {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const messages: string[] = [];
const check = (ok: boolean, label: string) => { messages.push(`${ok ? "PASS" : "FAIL"} ${label}`); };
const root = createRoot(document.getElementById("fixture")!);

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

async function run() {
  await act(async () => root.render(<Page />));

  // The add tile closes the grid as a 48px dashed ring carrying a plus.
  const add = addButton();
  const addRect = add.getBoundingClientRect();
  const addStyle = getComputedStyle(add);
  const lastTile = island().querySelector<HTMLElement>('[data-quick-link-id="b"] .quick-links-tile__icon')!;
  const lastRect = lastTile.getBoundingClientRect();
  check(addRect.width === 48 && addRect.height === 48
    && addStyle.borderStyle === "dashed" && addStyle.borderRadius === "50%"
    && add.querySelector("svg") !== null && add.getAttribute("aria-label") === "添加网址",
  "岛上图标末尾有虚线圆形加号按钮（48px、虚线边框、内含加号）");
  check(addRect.left > lastRect.right && Math.abs(addRect.top - lastRect.top) < 0.5,
    "添加按钮接在现有图标之后并在同一行顶部对齐");

  // Settings form rejects a duplicate URL before writing and keeps the user's draft.
  const settingsForm = settingsAdd();
  await setInput(settingsForm.nameInput, "重复");
  await setInput(settingsForm.urlInput, "https://a.example/");
  await click(settingsForm.button);
  check(savedLinks().length === 28 && settingsForm.nameInput.value === "重复"
    && settingsForm.urlInput.value === "https://a.example/"
    && settings().textContent?.includes("这个网址已经存在了") === true,
  "设置页新增重复网址会被拒绝并提示，保留已填表单且原数据不变");
  await setInput(settingsForm.nameInput, "");
  await setInput(settingsForm.urlInput, "");

  // Opening the add tile drafts a link in memory only; nothing is stored until saved.
  await click(addButton());
  const heading = island().querySelector<HTMLElement>(".quick-links-island__edit-title");
  check(heading?.textContent === "添加网址" && editorInputs().length === 2
    && document.activeElement === editorInputs()[0] && editorInputs()[0].value === ""
    && savedLinks().length === 28,
  "点加号打开空白编辑页，标题为添加网址并聚焦网址输入框，未写入存储");

  await click(saveButton());
  check(island().querySelector(".quick-links-editor") !== null
    && editorInputs()[0].getAttribute("aria-invalid") === "true" && savedLinks().length === 28,
  "网址为空时拒绝保存，仍停留在编辑页");

  await setInput(editorInputs()[0], "zhihu.com");
  await setInput(editorInputs()[1], "知乎");
  await click(saveButton());
  const added = lastSaved();
  check(savedLinks().length === 29 && added.name === "知乎" && added.url === "https://zhihu.com/"
    && added.tab === "default" && added.icon.source === "letter" && added.color === undefined
    && island().querySelector(".quick-links-editor") === null
    && tileIds().join() === ["a", "b", added.id].join()
    && document.querySelector(`[data-quick-link-row="${added.id}"]`) !== null,
  "保存后新网址归入当前标签页、排在最末并同步到设置页");

  // Cancel discards the draft; reopening starts from a clean form.
  await click(addButton());
  await setInput(editorInputs()[0], "cancel.example");
  await click(island().querySelector<HTMLButtonElement>(".quick-links-editor__cancel")!);
  check(savedLinks().length === 29 && island().querySelector(".quick-links-editor") === null
    && !savedLinks().some((link) => link.url.includes("cancel")),
  "取消新增不会写入存储");
  await click(addButton());
  check(editorInputs()[0].value === "", "再次打开新增表单不会残留上次取消的草稿");
  await click(island().querySelector<HTMLButtonElement>(".quick-links-island__edit-close")!);

  // Editing a link onto another link's URL is rejected before writing; quota failures keep the form.
  const openTileEditor = async (id: string) => {
    const icon = island().querySelector<HTMLElement>(`[data-quick-link-id="${id}"] .quick-links-tile__icon`)!;
    await act(async () => { icon.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); });
    await click(island().querySelector<HTMLButtonElement>(".quick-links-tile__action--edit")!);
  };
  await openTileEditor("a");
  await setInput(editorInputs()[0], "https://b.example/");
  await click(saveButton());
  check(savedLinks().find((link) => link.id === "a")?.url === "https://a.example/"
    && savedLinks().find((link) => link.id === "b")?.url === "https://b.example/"
    && savedLinks().length === 29 && island().querySelector(".quick-links-editor") !== null
    && (island().querySelector(".quick-links-editor__error")?.textContent ?? "").includes("这个网址已经存在了"),
  "编辑为重复网址会在写入前被拒绝并提示，原条目和对方条目都保留");
  await click(island().querySelector<HTMLButtonElement>(".quick-links-editor__cancel")!);
  check(island().querySelector(".quick-links-editor") === null, "取消重复编辑后返回岛");
  await openTileEditor("a");
  const originalSetItem = Storage.prototype.setItem;
  Storage.prototype.setItem = () => { throw new DOMException("QuotaExceededError", "QuotaExceededError"); };
  try {
    await setInput(editorInputs()[1], "改名失败");
    await click(saveButton());
  } finally {
    Storage.prototype.setItem = originalSetItem;
  }
  check(savedLinks().find((link) => link.id === "a")?.name === "a"
    && island().querySelector(".quick-links-editor") !== null
    && (island().querySelector(".quick-links-editor__error")?.textContent ?? "").includes("保存失败"),
  "本地存储满配额保存失败时编辑页保持打开并提示，原数据不变");
  await click(island().querySelector<HTMLButtonElement>(".quick-links-editor__cancel")!);

  // An empty tab keeps its single-row height and centres the same dashed add ring.
  await click(tabsIn()[1]);
  const empty = island().querySelector<HTMLElement>(".quick-links-island__empty");
  check(empty !== null && Math.abs(empty.getBoundingClientRect().height - 66) < 1
    && empty.querySelector(".quick-links-island__add") !== null
    && island().querySelector(".quick-links-island__grid") === null,
  "空标签页保持一行高度，空态中央显示加号按钮");
  const emptyAdd = addButton();
  check(emptyAdd.getBoundingClientRect().width === 48
    && getComputedStyle(emptyAdd).borderStyle === "dashed",
  "空态加号同样是虚线圆形按钮");
  await click(emptyAdd);
  await setInput(editorInputs()[0], "empty.example");
  await setInput(editorInputs()[1], "空页站");
  await click(saveButton());
  const last = lastSaved();
  check(savedLinks().length === 30 && last.name === "空页站" && last.tab === "empty"
    && tileIds().join() === last.id && tabsIn()[1].getAttribute("aria-selected") === "true",
  "在空标签页点加号新增的网址留在该标签页");

  // At the 30-link cap the tile stays visible but disabled with an explanatory tooltip.
  await click(tabsIn()[2]);
  const capped = addButton();
  check(capped.disabled && capped.title === "最多 30 个网址"
    && island().querySelector(".quick-links-island__grid--scroll") !== null,
  "网址达到 30 个上限后加号禁用并提示上限");
  await click(capped);
  check(island().querySelector(".quick-links-editor") === null && savedLinks().length === 30,
  "禁用后的加号不能再打开新增表单");

  await setInput(settingsForm.nameInput, "超额");
  await setInput(settingsForm.urlInput, "https://extra.example/");
  await click(settingsForm.button);
  check(savedLinks().length === 30 && settingsForm.nameInput.value === "超额"
    && settingsForm.urlInput.value === "https://extra.example/"
    && settings().textContent?.includes("最多只能保存 30 个网址") === true,
  "设置页第 31 条会被拒绝并提示上限，保留表单和原有 30 条");

  document.getElementById("results")!.textContent = messages.join("\n");
  document.documentElement.dataset.testResult = messages.some((line) => line.startsWith("FAIL")) ? "failed" : "passed";
}
void run().catch((error: unknown) => {
  document.getElementById("results")!.textContent = `${messages.join("\n")}\nFAIL ${String(error)}`;
  document.documentElement.dataset.testResult = "failed";
});
