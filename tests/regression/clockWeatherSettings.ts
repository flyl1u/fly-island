import { act } from "react";
import { TRANSLATIONS } from "../../src/i18n";
import { setClockWeatherSettings } from "../../src/features/weather";
import { CLOCK_WEATHER_KEY, loadClockWeatherSettings } from "../../src/features/weather/storage";
import { DISABLED_NATIVE_PLUGINS_KEY, NATIVE_PLUGINS_KEY, setNativePluginInstalled } from "../../src/features/plugins/native";
import { weatherLocationCalls } from "./settingsMocks";
import { PANEL_PREVIEW_STORAGE_KEY } from "../../src/windows/settings/storage";

export function prepareClockWeatherSettings(installed: boolean, automated: boolean) {
  localStorage.removeItem(DISABLED_NATIVE_PLUGINS_KEY);
  if (!installed) {
    localStorage.removeItem(NATIVE_PLUGINS_KEY);
    return;
  }
  localStorage.setItem(NATIVE_PLUGINS_KEY, JSON.stringify(["clockWeather"]));
  if (automated) {
    localStorage.removeItem(CLOCK_WEATHER_KEY);
  } else {
    localStorage.setItem(CLOCK_WEATHER_KEY, JSON.stringify({
      showClock: true, showWeather: true, location: { name: "北京 · 中国", latitude: 39.9, longitude: 116.4 },
    }));
  }
}

export async function checkClockWeatherSettingsPage(
  locale: "zh-CN" | "en",
  openPage: (category: string) => Promise<void>,
  click: (selector: string) => Promise<void>,
  check: (value: unknown, label: string) => void,
) {
  const categories = TRANSLATIONS[locale].settings.categories;
  const t = TRANSLATIONS[locale].settings.plugins.clockWeather;
  const market = TRANSLATIONS[locale].settings.plugins.market;
  const name = market.items.clockWeather.name;
  const cityInput = () => document.querySelector<HTMLInputElement>(`input[aria-label='${t.city}']`)!;
  const currentCity = () => document.querySelector(".clock-weather-settings__current")?.textContent;
  const saved = loadClockWeatherSettings;
  const toggle = (title: string) => [...document.querySelectorAll<HTMLElement>(".settings-row")]
    .find((row) => row.querySelector(".settings-row__title")?.textContent === title)!
    .querySelector<HTMLInputElement>("[role=switch]")!;
  const type = async (value: string) => act(async () => {
    const input = cityInput();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const search = async (value: string) => {
    await type(value);
    await act(async () => cityInput().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  };

  await openPage("clockWeather");
  check(!saved().autoLocate && !toggle(t.autoLocate).checked && weatherLocationCalls.length === 0,
    "Automatic location is off by default and sends no requests when opening settings");
  check(Boolean(cityInput()) && currentCity() === t.noCity && cityInput().placeholder === t.cityPlaceholder,
    "The standalone settings page says when no city is selected");
  await act(async () => toggle(t.showClock).click());
  check(saved().showClock === false && saved().showWeather === true, "Time and weather switches save independently");
  await act(async () => toggle(t.showClock).click());
  await search("Beijing");
  const result = document.querySelector<HTMLButtonElement>(".clock-weather-settings__cities button");
  check(Boolean(result?.textContent) && saved().location === null, "Searching lists cities without changing the saved selection");
  const selected = result!.textContent!;
  await act(async () => result!.click());
  check(saved().location?.latitude === 39.9 && saved().location?.longitude === 116.4
    && currentCity() === t.currentCity(selected) && !document.querySelector(".clock-weather-settings__cities"),
    "Selecting a city saves its coordinates and labels it as the current city");
  const originalInput = cityInput();

  await openPage("general");
  await openPage("clockWeather");
  check(cityInput() !== originalInput && cityInput().value === "" && cityInput().placeholder === t.otherCityPlaceholder
    && currentCity() === t.currentCity(selected) && saved().location?.name === selected,
    "Remounting keeps the selected city and leaves the search for choosing another");
  const row = cityInput().closest(".settings-row")!;
  check(row.scrollWidth <= row.clientWidth, "The location controls fit a narrow row");

  await act(async () => toggle(t.showWeather).click());
  check(toggle(t.autoLocate).disabled && weatherLocationCalls.length === 0,
    "Turning weather off disables automatic location without starting a request");
  await act(async () => toggle(t.showWeather).click());
  await act(async () => toggle(t.autoLocate).click());
  const located = "深圳市 · 广东省";
  check(saved().autoLocate && saved().location?.name === located && weatherLocationCalls.join() === "true"
    && document.body.textContent?.includes(t.autoLocateUpdated), "Turning automatic location on immediately locates silently");
  await search("Beijing");
  await act(async () => document.querySelector<HTMLButtonElement>(".clock-weather-settings__cities button")!.click());
  check(!toggle(t.autoLocate).checked && !saved().autoLocate && saved().location?.name === selected
    && document.body.textContent?.includes(t.autoLocateManual), "Picking a city saves it and explains that automatic location has been switched off");
  const autoRow = toggle(t.autoLocate).closest(".settings-row")!;
  check(autoRow.scrollWidth <= autoRow.clientWidth, "The automatic location controls and feedback fit the available width");
  const worldClockSearch = document.querySelector<HTMLInputElement>(
    `input[aria-label='${TRANSLATIONS[locale].worldClock.searchAriaLabel}']`,
  );
  const worldClockGroup = worldClockSearch?.closest(".settings-group");
  check(worldClockGroup && worldClockGroup.scrollWidth <= worldClockGroup.clientWidth
    && autoRow.getBoundingClientRect().bottom <= worldClockGroup.getBoundingClientRect().top,
    "Automatic location and world clock settings coexist without overlap or horizontal clipping");
  const searchStyle = getComputedStyle(worldClockSearch!);
  const textMeasure = document.createElement("canvas").getContext("2d")!;
  textMeasure.font = `${searchStyle.fontWeight} ${searchStyle.fontSize} ${searchStyle.fontFamily}`;
  const searchTextWidth = worldClockSearch!.clientWidth - parseFloat(searchStyle.paddingLeft) - parseFloat(searchStyle.paddingRight);
  check(textMeasure.measureText(worldClockSearch!.placeholder).width <= searchTextWidth,
    "The world clock search hint fits the narrow settings window");

  const selectedRecord = localStorage.getItem(CLOCK_WEATHER_KEY);
  await act(async () => setNativePluginInstalled("clockWeather", false));
  check(!document.querySelector(".settings-sidebar__item[data-category='clockWeather']")
    && document.querySelector(".settings-page__title")?.textContent === categories.plugins
    && localStorage.getItem(CLOCK_WEATHER_KEY) === selectedRecord,
    "Uninstalling from another view falls back to Plugins and keeps the saved settings");
  await click(`button[aria-label='${market.installNamed(name)}']`);
  await openPage("clockWeather");
  check(currentCity() === t.currentCity(selected) && saved().location?.name === selected,
    "Reinstalling restores the selected city on the weather page");

  await act(async () => document.querySelector<HTMLButtonElement>(`button[aria-label='${t.locate}']`)!.click());
  check(saved().location?.name === located && currentCity() === t.currentCity(located) && weatherLocationCalls.join() === "true,false",
    "Clicking Locate explicitly replaces the saved city");
  await act(async () => toggle(t.autoLocate).click());
  check(saved().autoLocate && saved().location?.name === located && document.body.textContent?.includes(t.autoLocateUnchanged),
    "Automatic location keeps the selected city when the network position has not moved");

  const worldClock = TRANSLATIONS[locale].worldClock;
  const secondaryRow = () => toggle(worldClock.showSecondary).closest(".settings-row")!;
  const action = (label: string) => [...secondaryRow().querySelectorAll("button")].find((button) => button.textContent?.trim() === label);
  const islandSettings = () => JSON.parse(localStorage.getItem("fly-island-settings")!);
  const setWidth = (collapsedAutoWidth: boolean) => act(async () => {
    localStorage.setItem("fly-island-settings", JSON.stringify({ ...islandSettings(), collapsedAutoWidth,
      collapsedWidth: 260, collapsedAutoWidthMin: 240, collapsedAutoWidthMax: 260 }));
    window.dispatchEvent(new StorageEvent("storage", { key: "fly-island-settings" }));
  });
  const clickAndPreview = async (button: HTMLButtonElement) => {
    localStorage.removeItem(PANEL_PREVIEW_STORAGE_KEY);
    await act(async () => button.click());
    check(JSON.parse(localStorage.getItem(PANEL_PREVIEW_STORAGE_KEY) ?? "null")?.mode === "collapsed",
      "The world clock action previews the collapsed island");
  };
  await act(async () => { setClockWeatherSettings({ showClock: false, worldClocks: [{ id: "tokyo", timeZone: "Asia/Tokyo", label: "Tokyo" }] }); });
  check(secondaryRow().textContent?.includes(worldClock.secondaryNeedsClock) && action(worldClock.enableIslandClock),
    "A saved second time zone explains how to turn the island clock on");
  await clickAndPreview(action(worldClock.enableIslandClock)!);
  check(saved().showClock && !action(worldClock.enableIslandClock), "The shortcut turns the island clock on and dismisses its hint");

  for (const automatic of [false, true]) {
    await setWidth(automatic);
    check(secondaryRow().textContent?.includes(worldClock.secondaryTooNarrow) && action(worldClock.widenIslandClock),
      `The narrow ${automatic ? "automatic upper bound" : "manual width"} offers to widen the island`);
    await clickAndPreview(action(worldClock.widenIslandClock)!);
    const widthSetting = automatic ? "collapsedAutoWidthMax" : "collapsedWidth";
    const otherSetting = automatic ? "collapsedWidth" : "collapsedAutoWidthMax";
    check(islandSettings()[widthSetting] > 260 && islandSettings()[otherSetting] === 260
      && islandSettings().collapsedAutoWidth === automatic && !action(worldClock.widenIslandClock),
      `Widening updates only the ${automatic ? "automatic upper bound" : "manual width"} and dismisses its hint`);
  }
}
