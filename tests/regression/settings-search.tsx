// pnpm dev, then open /tests/regression/settings-search.html, or run pnpm test:regression search.
// Searches the whole settings tree, then opens a result and clears the query again.
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../../src/styles/tokens.css";
import "../../src/styles/fonts.css";
import "../../src/styles/base.css";
import { SettingsWindow } from "../../src/windows/settings/SettingsWindow";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import "./settingsMocks";

Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: true });
localStorage.setItem(LOCALE_STORAGE_KEY, "zh-CN");
localStorage.removeItem("fly-island-settings");
localStorage.removeItem("fly-island-detached-settings");

const messages: string[] = [];
const consoleErrors: string[] = [];
const consoleError = console.error;
console.error = (...args: unknown[]) => {
  consoleErrors.push(args.map((arg) => String(arg)).join(" "));
  consoleError(...args);
};
const check = (condition: unknown, message: string) => {
  if (!condition) throw new Error(message);
  messages.push(`PASS ${message}`);
};
const element = <T extends Element = HTMLElement>(selector: string) => {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Missing ${selector}`);
  return found;
};
const typeInto = async (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const waitFor = async (probe: () => unknown, label: string) => {
  const started = performance.now();
  while (performance.now() - started < 10000) {
    // A short act per turn: updates that came from the async index build flush between turns.
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 60)); });
    if (probe()) return;
  }
  throw new Error(`Timed out waiting for ${label}`);
};
const settle = () => act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 80));
});

const root = createRoot(document.getElementById("root")!);

try {
  await act(async () => {
    root.render(<StrictMode><I18nProvider><SettingsWindow /></I18nProvider></StrictMode>);
  });

  const input = () => element<HTMLInputElement>(".settings-search-field__input");
  check(input().placeholder === "搜索设置", "The sidebar has a settings search field");

  await act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "f", ctrlKey: true, bubbles: true }));
  });
  check(document.activeElement === input(), "Ctrl+F focuses the search field");

  await typeInto(input(), "字体");
  await waitFor(() => document.querySelector(".settings-search__item")
    || document.querySelector(".settings-search__empty")?.textContent === "没有找到相关设置", "search results");
  if (!document.querySelector(".settings-search__item")) {
    throw new Error(`No search results. Panel: ${document.querySelector(".editor-panel")?.textContent} Errors: ${consoleErrors.slice(-4).join(" | ")}`);
  }
  const results = [...document.querySelectorAll<HTMLElement>(".settings-search__item")];
  check(results.length > 0 && results.some((item) => item.textContent?.includes("字体")),
    "Searching a label finds setting rows across pages");
  check(element(".settings-page__title").textContent === "搜索结果"
    && element(".settings-search__count").textContent?.includes("项"), "The panel lists the results and their count");

  const fontResult = results.find((item) => item.textContent?.includes("字体"))!;
  await act(async () => { fontResult.click(); });
  await settle();
  check(element(".settings-sidebar__item--active").getAttribute("data-category") === "appearance",
    "Picking a result opens the page that holds the setting");
  check(!!document.querySelector(".editor-panel .settings-row--found"), "The found row is brought into view and marked");

  await typeInto(input(), "图标栏最多显示");
  await waitFor(() => [...document.querySelectorAll(".settings-search__item")].some((item) => item.textContent?.includes("图标栏最多显示")), "icon-bar maximum search result");
  const barResult = [...document.querySelectorAll<HTMLElement>(".settings-search__item")].find((item) => item.textContent?.includes("图标栏最多显示"))!;
  await act(async () => barResult.click());
  await settle();
  check(element(".settings-sidebar__item--active").getAttribute("data-category") === "appearance"
    && document.querySelector(".settings-row--found .settings-row__title")?.textContent === "图标栏最多显示",
  "Searching the new maximum-count setting opens and marks its row");

  await typeInto(input(), "没有这个设置项");
  await waitFor(() => document.querySelector(".settings-search__empty")?.textContent === "没有找到相关设置", "empty state");
  check(element(".settings-search__empty").textContent === "没有找到相关设置", "An unmatched query says so");

  await act(async () => {
    input().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  check(input().value === "" && !document.querySelector(".settings-search__list"), "Esc clears the query and returns to the page");

  document.documentElement.dataset.testResult = "passed";
} catch (error) {
  document.documentElement.dataset.testResult = "failed";
  messages.push(`FAIL ${String(error)}`);
  console.error(error);
} finally {
  document.getElementById("results")!.textContent = messages.join("\n");
}
