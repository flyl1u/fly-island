import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { Channel } from "@tauri-apps/api/core";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nProvider, LOCALE_CODES, LOCALE_STORAGE_KEY, TRANSLATIONS, type LocaleCode } from "../../src/i18n";
import { DeviceDashboard } from "../../src/features/device-battery/DeviceDashboard";
import { DeviceBatterySettings } from "../../src/features/device-battery/DeviceBatterySettings";
import type { DeviceBatterySettings as StoredSettings } from "../../src/features/device-battery/model";
import { DEVICE_BATTERY_KEY, saveDeviceBatterySettings } from "../../src/features/device-battery/storage";
import { useLowBatteryAlert } from "../../src/features/device-battery/useLowBatteryAlert";
import "../../src/styles/tokens.css";
import "../../src/styles/base.css";

Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: true });
const params = new URLSearchParams(location.search);
const locale = params.get("lang") === "en" ? "en" : "zh-CN";
localStorage.setItem(LOCALE_STORAGE_KEY, locale);
if (params.get("theme") === "light") document.documentElement.dataset.tone = "light";
document.body.style.background = "var(--color-surface-dark)";
document.body.style.color = "var(--text-1)";
const t = TRANSLATIONS[locale].deviceBattery;
const calls: string[] = [];
let current = "speakers";
let fail = false;
let releaseBattery: (() => void) | undefined;
let openSettings = 0;
let reading = "dashboard";
const mouse = { id: "mouse", name: "Wireless mouse with a long device name", percent: 72, approximate: true, measurementState: "cached" };
const headset = { id: "headset", name: "Headset", percent: null, receiverOnly: true };
const lowHeadset = { id: "headset", name: "Headset", percent: 25, charging: false, measurementState: "current" };
mockIPC(async (command, payload) => {
  calls.push(command);
  await Promise.resolve();
  if (command === "device_battery_audio") {
    const args = payload as { target: "headset" | "speaker" | null };
    if (args.target && !fail) current = args.target === "speaker" ? "speakers" : "headphones";
    return { OperationSucceeded: !fail, ConsoleOutputId: current, Error: fail ? "Output restored" : "",
      Devices: [{ Id: "speakers", Name: "Speakers", Flow: 0 }, { Id: "headphones", Name: "Headphones", Flow: 0 }] };
  }
  if (command === "device_battery_read") {
    const { progress } = payload as { progress: Channel<unknown> };
    progress.onmessage({ devices: [mouse], errors: [] });
    await new Promise<void>((resolve) => { releaseBattery = resolve; });
    return { devices: reading === "dashboard" ? [mouse, headset] : [lowHeadset], errors: [] };
  }
  throw new Error(`Unexpected command ${command}`);
}, { shouldMockEvents: true });

const fixture = document.getElementById("fixture")!;
const app = createRoot(fixture);
const messages: string[] = [];
const check = (condition: unknown, label: string) => {
  if (!condition) throw new Error(label);
  messages.push(`PASS ${label}`);
};
function AlertProbe({ canShow }: { canShow: boolean }) {
  const alert = useLowBatteryAlert(true, canShow);
  return <output>{alert?.percent}</output>;
}
const render = (page: "devices" | "settings" | "alerts" | "none", canShow = true) => act(async () => {
  app.render(<StrictMode><I18nProvider>{page === "devices" ? <DeviceDashboard onOpenSettings={() => { openSettings += 1; }} />
    : page === "settings" ? <DeviceBatterySettings /> : page === "alerts" ? <AlertProbe canShow={canShow} /> : null}</I18nProvider></StrictMode>);
});
const output = (index: number) => fixture.querySelectorAll<HTMLButtonElement>(".device-dashboard__outputs button")[index];
const click = (element: HTMLElement) => act(async () => { element.click(); });
const scanCount = () => calls.filter((call) => call === "device_battery_read").length;
const alertPercent = () => fixture.querySelector("output")?.textContent;
const thresholdSlider = () => fixture.querySelector<HTMLInputElement>("input[type=range]");
const savedSettings = (): StoredSettings => JSON.parse(localStorage.getItem(DEVICE_BATTERY_KEY)!);
const changeAlertSettings = (enabled: boolean, percent: number) => act(async () => {
  saveDeviceBatterySettings({ ...savedSettings(), lowBattery: { enabled, percent } });
});
const changeLocale = (nextLocale: LocaleCode) => act(async () => {
  localStorage.setItem(LOCALE_STORAGE_KEY, nextLocale);
  window.dispatchEvent(new StorageEvent("storage", { key: LOCALE_STORAGE_KEY }));
});
const bindings = { speakerId: "speakers", headsetId: "headphones" };
const hasOriginalBindings = () => {
  const { speakerId, headsetId } = savedSettings();
  return speakerId === bindings.speakerId && headsetId === bindings.headsetId;
};

try {
  localStorage.setItem(DEVICE_BATTERY_KEY, JSON.stringify(bindings));
  await render("none");
  check(calls.length === 0, "An inactive Devices page sends no hardware requests");
  await render("devices");
  check(fixture.textContent?.includes("≈72") && fixture.textContent?.includes(t.cached), "Partial cached reading appears while the rest is pending");
  check(scanCount() === 1, "Strict Mode shares the initial scan");
  await act(async () => { releaseBattery?.(); });
  check(fixture.textContent?.includes(t.unknown) && fixture.scrollWidth <= fixture.clientWidth, "Unknown readings and long names fit the narrow island");
  check(output(0).getAttribute("aria-pressed") === "true" && !output(1).disabled, "Both bound outputs appear with the actual selected device");
  await click(output(1));
  check(output(1).getAttribute("aria-pressed") === "true", "Switch displays verified readback");
  fail = true;
  await click(output(0));
  check(output(1).getAttribute("aria-pressed") === "true" && fixture.querySelector("[role=alert]")?.textContent?.includes("restored"), "Failed switch preserves the actual output");
  const settingsLink = [...fixture.querySelectorAll("button")].find((button) => button.textContent === t.deviceSettings)!;
  await click(settingsLink);
  check(openSettings === 1, "Dashboard opens the Devices settings page");
  fail = false;
  await render("settings");
  await act(async () => { releaseBattery?.(); });
  check(fixture.textContent?.includes(t.speaker) && fixture.textContent?.includes(t.headset) && fixture.textContent?.includes(t.batteries),
    "Device settings shows both translated bindings and the readings");
  const toggle = fixture.querySelector<HTMLInputElement>("[role=switch]")!;
  const slider = thresholdSlider()!;
  check(toggle.labels?.[0]?.textContent === t.lowEnabled && toggle.checked && slider.value === "20",
    "Legacy settings show the low battery switch on and the default threshold");
  check(slider.min === "5" && slider.max === "50" && slider.step === "5", "The threshold slider covers 5% to 50% in 5% steps");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(slider, "35");
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  });
  check(savedSettings().lowBattery.percent === 35 && hasOriginalBindings(), "Saving a changed threshold preserves both audio bindings");
  await click(toggle);
  check(!thresholdSlider() && savedSettings().lowBattery.enabled === false && savedSettings().lowBattery.percent === 35 && hasOriginalBindings(),
    "Turning alerts off hides the slider and persists the switch with its threshold and bindings");
  await click(toggle);
  check(thresholdSlider()?.value === "35" && savedSettings().lowBattery.enabled === true && hasOriginalBindings(),
    "Turning alerts back on restores the saved threshold and preserves both bindings");
  for (const code of LOCALE_CODES) {
    await changeLocale(code);
    const { lowEnabled, lowEnabledHint, lowThreshold, lowThresholdHint, reset } = TRANSLATIONS[code].deviceBattery;
    const labels = fixture.textContent ?? "";
    check([lowEnabled, lowEnabledHint, lowThreshold, lowThresholdHint].every((label) => label && labels.includes(label))
      && fixture.querySelector(".settings-slider__reset")?.getAttribute("aria-label") === reset
      && fixture.scrollWidth <= fixture.clientWidth, `Low battery controls are translated and fit at 300px in ${code}`);
  }
  await changeLocale(locale);
  await click(fixture.querySelector<HTMLButtonElement>(".settings-slider__reset")!);
  check(thresholdSlider()?.value === "20" && savedSettings().lowBattery.percent === 20 && hasOriginalBindings(),
    "Resetting the threshold restores 20% and preserves both bindings");

  reading = "alert";
  await changeAlertSettings(true, 30);
  const beforeAlertScan = scanCount();
  await render("alerts");
  check(scanCount() === beforeAlertScan + 1, "Strict Mode starts one reminder scan");
  await changeAlertSettings(true, 20);
  check(scanCount() === beforeAlertScan + 1, "Changing the threshold during a scan sends no additional hardware request");
  await render("alerts", false);
  await act(async () => { releaseBattery?.(); });
  await render("alerts");
  check(!alertPercent() && scanCount() === beforeAlertScan + 1,
    "A scan that finishes while alerts cannot be shown is kept and uses the latest threshold on return");
  await changeAlertSettings(true, 30);
  check(alertPercent() === "25" && scanCount() === beforeAlertScan + 1, "A threshold change immediately reevaluates the saved reading without scanning");
  await changeAlertSettings(false, 30);
  check(!alertPercent(), "Turning alerts off clears the visible alert");
  await changeAlertSettings(true, 5);
  await changeAlertSettings(true, 30);
  check(!alertPercent() && scanCount() === beforeAlertScan + 1, "Reenabling alerts and changing the threshold cannot repeat this discharge or start a scan");
  await render("none");
  document.documentElement.dataset.testResult = "passed";
} catch (error) {
  messages.push(`FAIL ${String(error)}`);
  document.documentElement.dataset.testResult = "failed";
}
document.getElementById("results")!.textContent = messages.join("\n");
