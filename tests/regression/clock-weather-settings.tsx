import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../../src/styles/tokens.css";
import "../../src/styles/fonts.css";
import "../../src/styles/base.css";
import { SettingsWindow } from "../../src/windows/settings/SettingsWindow";
import { I18nProvider, LOCALE_STORAGE_KEY } from "../../src/i18n";
import { setClockWeatherSettings } from "../../src/features/weather";
import { checkClockWeatherSettingsPage, prepareClockWeatherSettings } from "./clockWeatherSettings";
import { checkClockWeatherSchedule } from "./clockWeatherSchedule";

const params = new URLSearchParams(location.search);
const automated = params.has("test");
const locale = params.get("locale") === "en" ? "en" : "zh-CN";
const theme = params.get("theme") === "light" ? "light" : "dark";
const hint = automated ? null : params.get("hint");
Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: automated });

const original = new Map(Object.entries(localStorage).filter(([key]) => key.startsWith("fly-island-")));
function restore() {
  for (const key of Object.keys(localStorage).filter((key) => key.startsWith("fly-island-"))) {
    if (!original.has(key)) localStorage.removeItem(key);
  }
  for (const [key, value] of original) localStorage.setItem(key, value);
}
window.addEventListener("beforeunload", restore);
localStorage.setItem(LOCALE_STORAGE_KEY, locale);
localStorage.setItem("fly-island-settings", JSON.stringify({ colorScheme: theme,
  ...(hint === "width" ? { collapsedAutoWidth: false, collapsedWidth: 260 } : {}),
}));
prepareClockWeatherSettings(true, automated);
if (hint === "width" || hint === "clock") {
  setClockWeatherSettings({ showClock: hint !== "clock", worldClocks: [{ id: "tokyo", timeZone: "Asia/Tokyo", label: "Tokyo" }] });
}
document.documentElement.style.setProperty("--island-font-scale", "1.2");

const root = createRoot(document.getElementById("root")!);
const mount = () => root.render(<StrictMode><I18nProvider><SettingsWindow /></I18nProvider></StrictMode>);
const click = async (selector: string) => {
  const button = document.querySelector<HTMLButtonElement>(selector);
  if (!button) throw new Error(`Missing ${selector}`);
  if (automated) await act(async () => button.click());
  else button.click();
};
const openPage = (category: string) => click(`.settings-sidebar__item[data-category='${category}']`);

if (automated) {
  const messages: string[] = [];
  const check = (condition: unknown, message: string) => {
    if (!condition) throw new Error(message);
    messages.push(`PASS ${message}`);
  };
  try {
    await act(async () => { mount(); });
    check(document.documentElement.dataset.theme === theme, "The settings use the requested color scheme");
    check(innerWidth === 560 && innerHeight === 420, "The settings run in a 560 × 420 viewport");
    await checkClockWeatherSettingsPage(locale, openPage, click, check);
    const row = document.querySelector(".clock-weather-settings__current")!.closest(".settings-row")!;
    check(parseFloat(getComputedStyle(row.querySelector(".settings-row__title")!).fontSize) >= 16.7,
      "Settings rows use the requested 120% font scale");
    await act(async () => { root.unmount(); });
    if (theme === "dark") await checkClockWeatherSchedule(check);
    document.documentElement.dataset.testResult = "passed";
  } catch (error) {
    document.documentElement.dataset.testResult = "failed";
    messages.push(`FAIL ${String(error)}`);
  } finally {
    restore();
    document.getElementById("results")!.textContent = messages.join("\n");
  }
} else {
  mount();
  const showWeatherPage = () => {
    if (!document.querySelector(".settings-sidebar__item[data-category='clockWeather']")) {
      window.requestAnimationFrame(showWeatherPage);
      return;
    }
    void openPage("clockWeather");
  };
  window.requestAnimationFrame(showWeatherPage);
}
