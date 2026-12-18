import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import { act, StrictMode } from "react";
import { mockIPC } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import { QuickLinksIslandPanel } from "../../src/features/quick-links/QuickLinksIslandPanel";
import { QuickLinksSettingsGroup } from "../../src/features/quick-links/QuickLinksSettingsGroup";
import {
  QUICK_LINKS_CUSTOM_ENGINES_KEY, QUICK_LINKS_KEY, QUICK_LINKS_SEARCH_ENGINE_KEY,
} from "../../src/features/quick-links/storage";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
localStorage.setItem(LOCALE_STORAGE_KEY, "zh-CN");
localStorage.setItem(QUICK_LINKS_KEY, JSON.stringify([
  { id: "a", name: "甲", url: "https://a.example/", icon: { source: "letter" } },
]));
localStorage.removeItem(QUICK_LINKS_CUSTOM_ENGINES_KEY);
localStorage.removeItem(QUICK_LINKS_SEARCH_ENGINE_KEY);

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

type SavedEngine = { id: string; name: string; template: string };
const savedEngines = (): SavedEngine[] => JSON.parse(localStorage.getItem(QUICK_LINKS_CUSTOM_ENGINES_KEY) ?? "[]") as SavedEngine[];
const settings = () => document.querySelector<HTMLElement>(".quick-links-settings-test")!;
const island = () => document.querySelector<HTMLElement>(".quick-links-island-test")!;
const engineLabel = () => island().querySelector<HTMLElement>(".quick-links-island__engine-label")!.textContent;
const click = async (element: Element) => { await act(async () => { (element as HTMLElement).click(); }); };
const setInput = async (input: HTMLInputElement, value: string) => {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

async function run() {
  await act(async () => root.render(<Page />));
  const engineOptions = () => [...settings().querySelectorAll<HTMLButtonElement>(".quick-links-settings__engine-option")];
  check(engineOptions().map((button) => button.textContent).join() === "必应,百度,谷歌"
    && engineLabel() === "必应",
  "默认显示三个内置搜索引擎，岛上当前为必应");
  check(savedEngines().length === 0 && localStorage.getItem(QUICK_LINKS_SEARCH_ENGINE_KEY) === null,
    "默认没有自定义搜索引擎");

  const custom = settings().querySelector<HTMLElement>(".quick-links-custom-engines")!;
  const nameInput = custom.querySelector<HTMLInputElement>('input[aria-label="引擎名称"]')!;
  const templateInput = custom.querySelector<HTMLInputElement>('input[aria-label="搜索地址"]')!;
  const addButton = custom.querySelector<HTMLButtonElement>(".quick-links-add__button")!;

  await setInput(nameInput, "知网");
  await setInput(templateInput, "https://example.com/search");
  await click(addButton);
  check(savedEngines().length === 0 && settings().textContent?.includes("请填写名称，并填写包含 %s 的 http(s) 搜索地址") === true,
    "缺少 %s 的搜索地址会被拒绝并提示");

  await setInput(nameInput, "知乎");
  await setInput(templateInput, "https://www.zhihu.com/search?type=content&q={query}");
  await click(addButton);
  const saved = savedEngines();
  check(saved.length === 1 && saved[0].name === "知乎"
    && saved[0].template === "https://www.zhihu.com/search?type=content&q=%s",
  "添加自定义搜索引擎后保存名称并把 {query} 归一为 %s");
  check(engineOptions().map((button) => button.textContent).join() === "必应,百度,谷歌,知乎",
    "设置页的搜索引擎选项包含新增的自定义引擎");
  check(engineOptions()[engineOptions().length - 1]?.getAttribute("aria-pressed") === "true"
    && engineLabel() === "知乎"
    && localStorage.getItem(QUICK_LINKS_SEARCH_ENGINE_KEY) === saved[0].id,
  "新添加的自定义引擎自动选中并在岛上显示");
  check(nameInput.value === "" && templateInput.value === "", "添加成功后清空表单");

  const searchInput = island().querySelector<HTMLInputElement>(".quick-links-island__input")!;
  await setInput(searchInput, "中文 测试");
  await click(island().querySelector<HTMLButtonElement>(".quick-links-island__search-go")!);
  check(opened.length === 1
    && opened[0] === "https://www.zhihu.com/search?type=content&q=%E4%B8%AD%E6%96%87%20%E6%B5%8B%E8%AF%95",
  "岛上搜索把搜索词填入自定义引擎模板");

  // A pasted full http(s) URL opens directly through the opener, never through the search engine.
  await setInput(searchInput, "https://example.com/path?private=demo");
  await click(island().querySelector<HTMLButtonElement>(".quick-links-island__search-go")!);
  check(opened.length === 2 && opened[1] === "https://example.com/path?private=demo"
    && searchInput.value === "",
  "搜索框输入完整 http(s) 网址时直接经 opener 打开，不把网址交给搜索引擎");

  // Switch to a built-in engine from the island's menu, then back to the custom one.
  await click(island().querySelector<HTMLButtonElement>(".quick-links-island__engine")!);
  const menuOptions = () => [...island().querySelectorAll<HTMLButtonElement>(".quick-links-island__engine-option")];
  check(menuOptions().map((button) => button.textContent).join() === "必应,百度,谷歌,知乎",
    "岛上引擎菜单列出内置和自定义引擎");
  await click(menuOptions()[0]);
  check(engineLabel() === "必应" && localStorage.getItem(QUICK_LINKS_SEARCH_ENGINE_KEY) === "bing",
    "可在岛上切换回内置搜索引擎");
  await click(island().querySelector<HTMLButtonElement>(".quick-links-island__engine")!);
  await click(menuOptions()[3]);
  check(engineLabel() === "知乎", "可再次选择自定义搜索引擎");

  // Removing the selected custom engine falls back to Bing and removes it from both lists.
  const removeButton = custom.querySelector<HTMLButtonElement>('button[aria-label="删除搜索引擎 知乎"]')!;
  check(Boolean(removeButton), "自定义搜索引擎列表提供删除按钮");
  await click(removeButton);
  check(savedEngines().length === 0 && engineOptions().length === 3
    && engineLabel() === "必应"
    && localStorage.getItem(QUICK_LINKS_SEARCH_ENGINE_KEY) === "bing",
  "删除当前选中的自定义引擎后自动回退必应并从列表移除");

  document.getElementById("results")!.textContent = messages.join("\n");
  document.documentElement.dataset.testResult = messages.some((line) => line.startsWith("FAIL")) ? "failed" : "passed";
}
void run().catch((error: unknown) => {
  document.getElementById("results")!.textContent = `${messages.join("\n")}\nFAIL ${String(error)}`;
  document.documentElement.dataset.testResult = "failed";
});
