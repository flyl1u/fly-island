// pnpm dev, then open /tests/regression/settings-sidebar.html. The settings page list on its own:
// groups set apart by space (named for screen readers) and About at the bottom. ?page=<category> starts there.
import { act, StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import "../../src/styles/tokens.css";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import { NATIVE_PLUGINS_KEY } from "../../src/features/plugins/native";
import { SettingsSidebar } from "../../src/windows/settings/SettingsSidebar";
import { SettingsSearchField } from "../../src/windows/settings/SettingsSearchField";
import { settingsCategoryFor, type SettingsCategory } from "../../src/windows/settings/categories";
import type { SettingsSearchController } from "../../src/windows/settings/useSettingsSearch";

const query = new URLSearchParams(location.search);
const manual = query.has("page");
const savedLocale = localStorage.getItem(LOCALE_STORAGE_KEY);
const savedPlugins = localStorage.getItem(NATIVE_PLUGINS_KEY);
localStorage.setItem(LOCALE_STORAGE_KEY, "zh-CN");
// The regression runner reuses each browser's storage; this fixture expects the base sidebar.
if (!manual) localStorage.setItem(NATIVE_PLUGINS_KEY, "[]");
window.addEventListener("beforeunload", () => {
  if (savedLocale === null) localStorage.removeItem(LOCALE_STORAGE_KEY);
  else localStorage.setItem(LOCALE_STORAGE_KEY, savedLocale);
  if (manual) return;
  if (savedPlugins === null) localStorage.removeItem(NATIVE_PLUGINS_KEY);
  else localStorage.setItem(NATIVE_PLUGINS_KEY, savedPlugins);
});
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let opened: SettingsCategory[] = [];
const noop = () => {};
const search: SettingsSearchController = {
  query: "",
  searching: false,
  loading: false,
  results: [],
  activeIndex: 0,
  inputRef: { current: null },
  onChange: noop,
  clear: noop,
  move: noop,
  setActiveIndex: noop,
  open: noop,
  openActive: noop,
  titleFor: () => "",
};
function Sidebar({ start }: { start: SettingsCategory }) {
  const [category, setCategory] = useState<SettingsCategory>(start);
  return (
    <SettingsSidebar
      category={category}
      searchField={<SettingsSearchField search={search} />}
      onCategoryChange={(next) => {
        opened.push(next);
        setCategory(next);
      }}
    />
  );
}

const messages: string[] = [];
const check = (condition: unknown, message: string) => {
  if (!condition) throw new Error(message);
  messages.push(`PASS ${message}`);
};
const host = document.getElementById("sidebar")!;
const root = createRoot(host);
const mount = (start: SettingsCategory) =>
  act(async () => {
    root.render(<StrictMode><I18nProvider><Sidebar start={start} /></I18nProvider></StrictMode>);
  });
const element = <T extends Element = HTMLElement>(selector: string) => {
  const found = host.querySelector<T>(selector);
  if (!found) throw new Error(`Missing ${selector}`);
  return found;
};
const listed = () => [...host.querySelectorAll<HTMLElement>(".settings-sidebar__item[data-category]")].map((item) => item.dataset.category!);
try {
  await mount(settingsCategoryFor(query.get("page") ?? "") ?? "general");
  if (manual) throw "manual";

  const groups = () => [...host.querySelectorAll<HTMLElement>(".settings-sidebar__group")].map((group) => group.getAttribute("aria-label")).filter(Boolean);
  check(groups().join("|") === "基础|功能|AI Agent" && !host.querySelector(".settings-sidebar__heading"),
    "Pages sit in three named groups (Plugins and About after them), set apart by space rather than visible headings");
  check(host.querySelector(".settings-search-field__input") && !host.querySelector("button[aria-expanded]"),
    "The sidebar starts with a search field and has nothing to fold");
  check(listed().join() === "general,appearance,todos,music,translation,clipboard,messages,agents,agentConnect,plugins,about",
    "Every page is listed once, in sidebar order");
  const listGroups = [...host.querySelectorAll<HTMLElement>(".settings-sidebar__list .settings-sidebar__group")];
  const lastGroup = listGroups[listGroups.length - 1];
  // Plugins now shares the final untitled group with About; the author link still follows.
  check(!host.querySelector(".settings-sidebar__footer") && !lastGroup?.getAttribute("aria-label")
    && [...lastGroup.querySelectorAll<HTMLElement>("[data-category]")].map(item => item.dataset.category).join() === "plugins,about"
    && lastGroup.previousElementSibling?.querySelector("li:last-child [data-category='agentConnect']"),
    "Plugins then About share the final untitled group below Connection, not pinned to a footer");
  check(settingsCategoryFor("plugins") === "plugins" && settingsCategoryFor("clockWeather") === "clockWeather"
    && settingsCategoryFor("centeredClock") === "centeredClock", "Plugin routes remain available, including optional clock pages");
  check(element(".settings-sidebar__item--active").dataset.category === "general", "The open page is marked");
  await act(async () => { element<HTMLButtonElement>("[data-category='clipboard']").click(); });
  check(opened[opened.length - 1] === "clipboard" && element(".settings-sidebar__item--active").dataset.category === "clipboard"
    && element("[data-category='clipboard']").getAttribute("aria-current") === "page", "Clicking a page opens and marks it");

  document.documentElement.dataset.testResult = "passed";
} catch (error) {
  if (error !== "manual") {
    document.documentElement.dataset.testResult = "failed";
    messages.push(`FAIL ${String(error)}`);
    console.error(error);
  }
} finally {
  document.getElementById("results")!.textContent = messages.join("\n");
}
