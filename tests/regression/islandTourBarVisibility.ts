import { act } from "react";
import { emit } from "@tauri-apps/api/event";
import { loadSettings } from "../../src/features/appearance/storage";
import { FIRST_LAUNCH_SETTINGS } from "../../src/features/appearance/settingsDefaults";
import type { IslandSettings } from "../../src/features/appearance/types";
import type { BatterySnapshot } from "../../src/features/battery/snapshot";
import { seedFirstLaunchDefaults } from "../../src/features/onboarding/storage";
import { setClockWeatherSettings } from "../../src/features/weather";
import { TRANSLATIONS } from "../../src/i18n";
import { clockWeatherMock } from "./clockWeatherIsland";
import { TOUR_SHELF } from "./islandTourMocks";

const city = { name: "北京", latitude: 39.9, longitude: 116.4 };
const settingsKey = "fly-island-settings";
const shortcutKey = "fly-island-translation-settings";
const full: BatterySnapshot = { percent: 80, pluggedIn: true, charging: false, secondsRemaining: null, details: null };
export const barVisibilityMock = { shelf: TOUR_SHELF.slice(0, 0), battery: full };
let fresh: IslandSettings;
export function prepareBarVisibility() {
  for (const key of Object.keys(localStorage).filter((key) => key.startsWith("fly-island-"))) localStorage.removeItem(key);
  seedFirstLaunchDefaults();
  fresh = loadSettings();
  localStorage.setItem(settingsKey, JSON.stringify({ ...fresh, autoTuck: false, autoCollapseSeconds: 0,
    headerWheelPages: true, collapsedAutoWidthMax: 340, agentAlertWaiting: false, agentAlertCompleted: false, agentAlertFailed: false }));
  localStorage.setItem("fly-island-locale", "zh-CN");
  localStorage.setItem("fly-island-detached-settings", "false");
  localStorage.removeItem("fly-island-native-plugins-disabled");
  localStorage.setItem("fly-island-native-plugins", JSON.stringify(["battery", "clockWeather"]));
  localStorage.setItem("fly-island-clock-weather", JSON.stringify({ showClock: false, showWeather: true, location: city }));
}

type Tour = {
  mount: () => void;
  click: (selector: string) => Promise<void>;
  settle: (ms: number) => Promise<void>;
  check: (condition: unknown, message: string) => void;
  results: HTMLElement;
  messages: string[];
};

export async function checkBarVisibilityTour({ mount, click, settle, check, results, messages }: Tour) {
  const t = TRANSLATIONS["zh-CN"];
  const bar = (page: string) => document.querySelector(`.dot-button--${page}`);
  const sample = (page: string) => document.querySelector(`.agent-page-preview__page--${page}`);
  const write = (key: string, value: unknown) => act(async () => {
    localStorage.setItem(key, JSON.stringify(value));
    window.dispatchEvent(new StorageEvent("storage", { key }));
  });
  const patch = (value: Partial<IslandSettings>) => write(settingsKey, { ...loadSettings(), ...value });
  const openSettings = async (page: string) => {
    await click(".island-settings-button");
    await click(`.settings-sidebar__item[data-category='${page}']`);
  };
  const row = (title: string) => [...document.querySelectorAll(".settings-row")]
    .find((entry) => entry.querySelector(".settings-row__title")?.textContent === title);
  const warning = (title: string) => row(title)?.querySelector(".settings-row__warning")?.textContent;
  const wheel = () => act(async () => {
    document.querySelector(".island__header")!.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 120 }));
  });
  try {
    check(JSON.stringify(fresh) === JSON.stringify(FIRST_LAUNCH_SETTINGS)
      && !fresh.translationShowInBar && fresh.fileShelfBarMode === "whenFiles" && fresh.batteryHideWhenFullInBar && !fresh.weatherShowInBar,
    "Fresh profile was seeded with all four new defaults");
    await act(async () => mount());
    await settle(800);
    await click(".island__open-button");
    await click(".dot-button--clipboard");
    check(!bar("translation") && !bar("shelf") && !bar("battery") && !bar("forecast"), "Fresh bar hides all four conditional icons");
    await wheel();
    await settle(700);
    check(bar("messages")?.getAttribute("aria-pressed") === "true", "Wheel skips hidden entries");
    await click(".island__collapse-target");
    await click(".island__weather-button");
    check(document.querySelector(".forecast-panel") && !bar("forecast"), "Collapsed weather still opens the forecast directly");

    await act(async () => { barVisibilityMock.shelf = TOUR_SHELF.slice(0, 1); await emit("file-shelf-changed"); });
    await settle(250);
    check(bar("shelf"), "A file on the shelf reveals the icon");
    await click(".dot-button--shelf");
    await act(async () => { barVisibilityMock.shelf = []; await emit("file-shelf-changed"); });
    await settle(400);
    check(bar("shelf")?.getAttribute("aria-current") === "page" && document.querySelector(".shelf-panel"), "Clearing the shelf keeps its currently open page");
    await click(".dot-button--todo");
    check(!bar("shelf"), "Leaving the empty shelf hides the icon");

    barVisibilityMock.battery = { ...full, pluggedIn: false };
    await settle(1600);
    check(bar("battery"), "Unplugging AC brings the battery icon back even outside the battery page");
    barVisibilityMock.battery = full;
    await settle(1600);
    check(!bar("battery"), "At the idle 80% charge limit the icon is hidden again");

    const shortcut = JSON.parse(localStorage.getItem(shortcutKey)!);
    await write(shortcutKey, { ...shortcut, shortcutEnabled: false });
    check(bar("translation"), "Disabling the shortcut forces a translation entry");
    await openSettings("translation");
    check(warning(t.settings.translation.showInBar) === t.settings.translation.barRequired, "Translation row explains the forced entry");
    await write(shortcutKey, { ...shortcut, shortcut: "" });
    check(bar("translation"), "An empty shortcut also forces the entry");
    await write(shortcutKey, shortcut);
    check(!bar("translation"), "Restoring a usable shortcut hides the translation entry again");

    await patch({ collapsedHidden: ["weather"] });
    check(bar("forecast"), "A hidden collapsed weather slot forces the forecast entry");
    await click(".settings-sidebar__item[data-category='clockWeather']");
    check(warning(t.settings.plugins.clockWeather.showInBar) === t.settings.plugins.clockWeather.barRequired, "Weather row explains the forced entry");
    await patch({ collapsedHidden: [], collapsedAutoWidth: false, collapsedWidth: 160 });
    check(bar("forecast"), "A narrow collapsed island keeps a forecast entry");
    await patch({ collapsedAutoWidth: true });
    clockWeatherMock.offline = true;
    await act(async () => setClockWeatherSettings({ location: { name: "Offline", latitude: 40, longitude: 116 } }));
    await settle(150);
    check(bar("forecast"), "Missing weather readings keep a forecast entry");
    clockWeatherMock.offline = false;
    await act(async () => setClockWeatherSettings({ location: city }));
    await settle(150);
    check(!bar("forecast"), "A readable collapsed weather slot removes the fallback");

    await click(".settings-sidebar__item[data-category='appearance']");
    check(!sample("translation") && !sample("shelf") && !sample("battery") && !sample("forecast"), "Appearance preview follows the live visibility rules");
    await patch({ collapsedHidden: ["weather"] });
    await write(shortcutKey, { ...shortcut, shortcutEnabled: false });
    check(sample("translation") && sample("forecast"), "Appearance preview includes the forced entries");
    await act(async () => setClockWeatherSettings({ showWeather: false }));
    check(!bar("forecast") && !sample("forecast"), "The original weather feature switch still disables its entire page");
    await act(async () => setClockWeatherSettings({ showWeather: true }));
    await patch({ collapsedHidden: [] });
    await write(shortcutKey, shortcut);

    const { translationShowInBar, fileShelfBarMode, weatherShowInBar, batteryHideWhenFullInBar, ...old } = loadSettings();
    await write(settingsKey, old);
    check(bar("translation") && bar("shelf") && bar("battery") && bar("forecast"), "Old stored settings without new fields keep the original header");
    check(sample("translation") && sample("shelf") && sample("battery") && sample("forecast"), "Old profile preview also keeps every entry");
    await click(".settings-sidebar__item[data-category='battery']");
    check(row(t.battery.hideWhenFull) && row(t.battery.hideFullInBar), "Old collapsed battery option and new bar option are separate rows");
    await click(".settings-sidebar__item[data-category='clipboard']");
    check(row(t.settings.fileShelf.barMode)?.querySelector("button[aria-pressed='true']")?.textContent === t.settings.fileShelf.barAlways,
      "Migrated shelf preference selects Always");
    results.textContent = messages.join("\n");
    results.dataset.result = "passed";
  } catch (error) {
    results.textContent = `${messages.join("\n")}\nFAIL ${error}`;
    results.dataset.result = "failed";
  }
}
