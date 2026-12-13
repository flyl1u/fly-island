// pnpm dev, then open /tests/regression/settings-sidebar.html. The settings page list on its own:
// groups set apart by space (named for screen readers) and About at the bottom. ?page=<category> starts there.
import { act, StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { Puzzle } from "lucide-react";
import "../../src/styles/tokens.css";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import { NATIVE_PLUGINS_KEY } from "../../src/features/plugins/native";
import { SettingsSidebar } from "../../src/windows/settings/SettingsSidebar";
import { SettingsSearchField } from "../../src/windows/settings/SettingsSearchField";
import { SETTINGS_CATEGORIES, settingsCategoryFor, type SettingsCategory } from "../../src/windows/settings/categories";
import { LEGACY_SIDEBAR_ICONS } from "../../src/windows/settings/legacySidebarIcons";
import { LEGACY_SETTINGS_UI_KEY, saveLegacySettingsUi } from "../../src/windows/settings/legacyUi";
import type { SettingsSearchController } from "../../src/windows/settings/useSettingsSearch";

const query = new URLSearchParams(location.search);
const manual = query.has("page");
const savedLocale = localStorage.getItem(LOCALE_STORAGE_KEY);
const savedPlugins = localStorage.getItem(NATIVE_PLUGINS_KEY);
const savedLegacyUi = localStorage.getItem(LEGACY_SETTINGS_UI_KEY);
localStorage.setItem(LOCALE_STORAGE_KEY, "zh-CN");
// The regression runner reuses each browser's storage; this fixture expects the base sidebar.
if (!manual) {
  localStorage.setItem(NATIVE_PLUGINS_KEY, "[]");
  localStorage.removeItem(LEGACY_SETTINGS_UI_KEY);
}
window.addEventListener("beforeunload", () => {
  if (savedLocale === null) localStorage.removeItem(LOCALE_STORAGE_KEY);
  else localStorage.setItem(LOCALE_STORAGE_KEY, savedLocale);
  if (manual) return;
  if (savedPlugins === null) localStorage.removeItem(NATIVE_PLUGINS_KEY);
  else localStorage.setItem(NATIVE_PLUGINS_KEY, savedPlugins);
  if (savedLegacyUi === null) localStorage.removeItem(LEGACY_SETTINGS_UI_KEY);
  else localStorage.setItem(LEGACY_SETTINGS_UI_KEY, savedLegacyUi);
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
  check(listed().join() === "general,appearance,todos,music,translation,clipboard,messages,agents,plugins,about",
    "Every page is listed once, in sidebar order");
  const listGroups = [...host.querySelectorAll<HTMLElement>(".settings-sidebar__list .settings-sidebar__group")];
  const lastGroup = listGroups[listGroups.length - 1];
  // Plugins now shares the final untitled group with About; the author link still follows.
  check(!host.querySelector(".settings-sidebar__footer") && !lastGroup?.getAttribute("aria-label")
    && [...lastGroup.querySelectorAll<HTMLElement>("[data-category]")].map(item => item.dataset.category).join() === "plugins,about"
    && lastGroup.previousElementSibling?.querySelector("li:last-child [data-category='agents']"),
    "Plugins then About share the final untitled group below AI Tools, not pinned to a footer");
  check(settingsCategoryFor("plugins") === "plugins" && settingsCategoryFor("clockWeather") === "clockWeather"
    && settingsCategoryFor("centeredClock") === "centeredClock", "Plugin routes remain available, including optional clock pages");
  check(element(".settings-sidebar__item--active").dataset.category === "general", "The open page is marked");
  await act(async () => { element<HTMLButtonElement>("[data-category='clipboard']").click(); });
  check(opened[opened.length - 1] === "clipboard" && element(".settings-sidebar__item--active").dataset.category === "clipboard"
    && element("[data-category='clipboard']").getAttribute("aria-current") === "page", "Clicking a page opens and marks it");

  // Classic line icons: every fixed category has an explicit icon (no Puzzle fallback),
  // and toggling switches between SVG line icons and colored category icons with storage sync.
  check(SETTINGS_CATEGORIES.every((cat) => cat === "plugins"
    ? LEGACY_SIDEBAR_ICONS[cat] === Puzzle
    : Boolean(LEGACY_SIDEBAR_ICONS[cat]) && LEGACY_SIDEBAR_ICONS[cat] !== Puzzle),
    "Every fixed settings category has a dedicated legacy line icon without falling back to Puzzle");

  // Render every fixed category's legacy icon directly as well as plugin-backed sidebar pages.
  const probe = document.createElement("div");
  const probeRoot = createRoot(probe);
  await act(async () => {
    probeRoot.render(
      <>{SETTINGS_CATEGORIES.map((cat) => {
        const Icon = LEGACY_SIDEBAR_ICONS[cat];
        return <span key={cat} data-static-category={cat}><Icon size={16} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" /></span>;
      })}</>,
    );
  });
  check(SETTINGS_CATEGORIES.every((cat) => {
    const slot = probe.querySelector(`[data-static-category='${cat}']`);
    const svg = slot?.querySelector("svg");
    return Boolean(svg) && (cat === "plugins" || !svg!.classList.contains("lucide-puzzle"));
  }), "Every fixed settings category renders a non-Puzzle SVG line icon");
  await act(async () => { probeRoot.unmount(); });

  await act(async () => {
    localStorage.setItem(NATIVE_PLUGINS_KEY, JSON.stringify(["clockWeather", "centeredClock", "screenshot", "battery"]));
    window.dispatchEvent(new StorageEvent("storage", { key: NATIVE_PLUGINS_KEY }));
  });
  const items = () => [...host.querySelectorAll<HTMLElement>(".settings-sidebar__item[data-category]")];
  check(items().every((item) => Boolean(item.querySelector(".settings-category-icon")) && !item.querySelector(":scope > svg")),
    "Colored category icons are shown by default");

  await act(async () => { saveLegacySettingsUi(true); });
  check(localStorage.getItem(LEGACY_SETTINGS_UI_KEY) === "true" && Boolean(host.querySelector(".settings-sidebar--legacy"))
    && items().length === 14 // Ten fixed entries after the AI pages merge, plus four installed plugins.
    && items().every((item) => Boolean(item.querySelector(":scope > svg")) && !item.querySelector(".settings-category-icon"))
    && items().every((item) => item.dataset.category === "plugins" || !item.querySelector(":scope > svg.lucide-puzzle"))
    && Boolean(host.querySelector(".settings-sidebar__item--link > svg:not(.settings-sidebar__external)")),
    "Enabling classic icons writes storage and renders dedicated SVG line icons across base, plugin and author entries");

  await act(async () => { saveLegacySettingsUi(false); });
  check(localStorage.getItem(LEGACY_SETTINGS_UI_KEY) === "false" && !host.querySelector(".settings-sidebar--legacy")
    && items().every((item) => Boolean(item.querySelector(".settings-category-icon")) && !item.querySelector(":scope > svg")),
    "Disabling classic icons writes false and restores colored category icons");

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
