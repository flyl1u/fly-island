import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { I18nProvider, LOCALE_STORAGE_KEY, TRANSLATIONS } from "../../src/i18n";
import { windowTopmostText } from "../../src/i18n/sections/settings/windowTopmost";
import { DEFAULT_SETTINGS } from "../../src/features/appearance/settings";
import { DISABLED_NATIVE_PLUGINS_KEY, NATIVE_PLUGINS_KEY } from "../../src/features/plugins/native";
import { loadWindowTopmostPreferences, WINDOW_TOPMOST_STORAGE_KEY } from "../../src/features/window-topmost/storage";
import { useIslandWindowTopmost } from "../../src/windows/island/useIslandWindowTopmost";
import { PluginMarket } from "../../src/windows/settings/PluginMarket";
import { WindowTopmostSettingsPage } from "../../src/windows/settings/WindowTopmostSettingsPage";

Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: true });
localStorage.setItem(LOCALE_STORAGE_KEY, "zh-CN");
for (const key of [WINDOW_TOPMOST_STORAGE_KEY, NATIVE_PLUGINS_KEY, DISABLED_NATIVE_PLUGINS_KEY]) localStorage.removeItem(key);

const t = windowTopmostText("zh-CN");
const market = TRANSLATIONS["zh-CN"].settings.plugins.market;
const name = market.items["window-topmost"].name;
const occupied = "Ctrl+Shift+F9";
const chosen = "Ctrl+Shift+F10";
const attempts: string[] = [];
let active = "";
let listed = 0;
let nativeExclusions: string[] = [];
mockWindows("main");
mockIPC((command, payload) => {
  if (command === "get_plugins") return { registry: { developerMode: false, indexUrl: "", installed: {} }, live: {} };
  if (command === "list_window_topmost_apps") {
    listed++;
    return [
      { executable: "weixin.exe", name: "微信" },
      { executable: "notepad.exe", name: "记事本" },
    ];
  }
  if (command !== "configure_window_topmost") return null;
  const args = payload as { enabled: boolean; shortcut: string; options: { excludedApps: string[] } };
  if (args.shortcut) attempts.push(args.shortcut);
  if (args.shortcut === occupied) return Promise.reject("occupied");
  active = args.enabled ? args.shortcut : "";
  nativeExclusions = args.options.excludedApps;
  return null;
}, { shouldMockEvents: true });

function Harness() {
  useIslandWindowTopmost();
  const [page, setPage] = useState("");
  return page === "plugin:window-topmost" ? <WindowTopmostSettingsPage settings={DEFAULT_SETTINGS} />
    : <PluginMarket settings={DEFAULT_SETTINGS} onSettingsChange={() => {}} onOpenSettings={(plugin) => setPage(plugin.category)} />;
}

const results = document.getElementById("results")!;
function check(pass: unknown, message: string) {
  if (!pass) throw new Error(message);
  results.textContent += `PASS ${message}\n`;
}

const click = (selector: string) => act(async () => {
  const button = document.querySelector<HTMLButtonElement>(selector);
  if (!button) throw new Error("Missing " + selector);
  button.click();
});

async function record(key: string) {
  await click(".shortcut-record-button");
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key, code: key, ctrlKey: true, shiftKey: true }));
  });
}

try {
  const root = createRoot(document.getElementById("root")!);
  await act(async () => root.render(<I18nProvider><Harness /></I18nProvider>));
  await click(`button[aria-label="${market.installNamed(name)}"]`);
  check(document.querySelector(".shortcut-record-button")?.textContent === t.chooseShortcut && !attempts.length,
    "Install opens shortcut setup and claims no shortcut");
  await record("F9");
  check(document.querySelector('[role="alert"]')?.textContent === t.occupied && !loadWindowTopmostPreferences().shortcut,
    "An occupied shortcut reports a conflict and is not saved");
  await record("F10");
  check(loadWindowTopmostPreferences().shortcut === chosen && active === chosen,
    "A free shortcut registers and is saved");
  await record("F9");
  check(loadWindowTopmostPreferences().shortcut === chosen && active === chosen,
    "A failed change leaves the previous shortcut active");
  await click(`button[aria-label="${t.clearShortcut}"]`);
  check(!loadWindowTopmostPreferences().shortcut && !active &&
    document.querySelector(".shortcut-record-button")?.textContent === t.chooseShortcut,
    "Clear releases the shortcut and returns to setup");
  check(!listed, "The list is read only when app selection is needed");
  const picker = [...document.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === t.chooseApps)!;
  await act(async () => picker.click());
  const search = document.querySelector<HTMLInputElement>('input[type="search"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(search, "微信");
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });
  check(listed > 0 && !!document.querySelector(`button[aria-label="${t.addNamed("微信")}"]`)
    && !document.querySelector(`button[aria-label="${t.addNamed("记事本")}"]`),
    "The picker filters by the visible app name");
  await click(`button[aria-label="${t.addNamed("微信")}"]`);
  check(loadWindowTopmostPreferences().excludedApps[0] === "weixin.exe" && nativeExclusions[0] === "weixin.exe",
    "One click saves the application's existing executable rule and applies it");
  await click(`button[aria-label="${t.removeNamed("微信")}"]`);
  check(!loadWindowTopmostPreferences().excludedApps.length && !nativeExclusions.length,
    "Removing an app clears its rule from storage and the native options");
  document.documentElement.dataset.testResult = "passed";
} catch (error) {
  results.textContent += `FAIL ${String(error)}\n`;
  document.documentElement.dataset.testResult = "failed";
}
