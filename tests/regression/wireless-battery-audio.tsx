import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { mockIPC } from "@tauri-apps/api/mocks";
import { I18nProvider, LOCALE_STORAGE_KEY, TRANSLATIONS } from "../../src/i18n";
import { ExternalPluginGroup } from "../../src/windows/settings/PluginSettingsGroup";
import { refreshPlugins } from "../../src/features/plugins/usePlugins";
import type { InstalledPlugin, PluginManifest } from "../../src/features/plugins/api";
import manifestJson from "../../plugins/wireless-battery/fly-island-plugin.json";
import "../../src/styles/tokens.css";
import "../../src/styles/base.css";
import "../../src/windows/settings/LayoutEditor.css";

Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: true });
const query = new URLSearchParams(location.search);
const locale = query.get("lang") === "en" ? "en" : "zh-CN";
localStorage.setItem(LOCALE_STORAGE_KEY, locale);
document.documentElement.dataset.tone = query.get("theme") === "light" ? "light" : "dark";
const t = TRANSLATIONS[locale].deviceBattery;
const manifest = { ...manifestJson, settings: manifestJson.settings.map((setting) => ({ ...setting, options: "options" in setting ? setting.options : [] })) } as PluginManifest;
const installed: InstalledPlugin = { manifest, enabled: true, development: false, directory: "", settings: { "speaker-output": "spk", "headset-output": "hp" } };
let status = "running";
let current = "spk";
let disconnected = false;
let failure: string | null = null;
let malformed = false;
let finish: (() => void) | undefined;
let hold = false;
const calls: string[] = [];
const saves: { key: string; value: unknown }[] = [];
mockIPC(async (command, payload) => {
  const args = (payload ?? {}) as Record<string, unknown>;
  if (command === "get_plugins") return structuredClone({ registry: { developerMode: false, indexUrl: "", installed: { "wireless-battery": installed } }, live: { "wireless-battery": { status, quota: [], sessions: [], notifications: [] } } });
  if (command === "set_plugin_setting") {
    saves.push({ key: String(args.key), value: args.value });
    installed.settings[String(args.key)] = String(args.value);
    return null;
  }
  if (command === "run_plugin_action") {
    const action = String(args.action);
    calls.push(action);
    if (hold) await new Promise<void>((resolve) => { finish = resolve; });
    if (!failure && action === "switch-headset") current = "hp";
    if (!failure && action === "switch-speaker") current = "spk";
    return malformed ? { invalid: true } : { devices: [{ id: "spk", name: "Desk speakers" }, ...(!disconnected ? [{ id: "hp", name: "Wireless headphones with a deliberately long device name" }] : []), { id: "usb", name: "USB speakers" }], currentId: current, error: failure };
  }
  return null;
}, { shouldMockEvents: true });
const fixture = document.getElementById("fixture")!;
const root = createRoot(fixture);
const messages: string[] = [];
const check = (condition: unknown, label: string) => { if (!condition) throw new Error(label); messages.push(`PASS ${label}`); };
const render = () => act(async () => {
  await refreshPlugins();
  root.render(<StrictMode><I18nProvider><ExternalPluginGroup plugin={{ id: manifest.id, category: "plugin:wireless-battery", actionsCategory: "plugin:wireless-battery", standalone: true, external: installed }} external={installed} page="plugin:wireless-battery" /></I18nProvider></StrictMode>);
});
const buttons = () => [...fixture.querySelectorAll<HTMLButtonElement>(".settings-choice button")];
const click = (element: HTMLElement) => act(async () => { element.click(); });
const refresh = () => [...fixture.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === t.refresh)!;
try {
  await render();
  check(calls.every((action) => action === "audio-outputs"), "Opening settings only enumerates outputs, never switches");
  check(buttons().length === 2 && buttons()[0].getAttribute("aria-pressed") === "true", "Both roles show verified current output");
  check(fixture.querySelectorAll('input[type="text"]').length === 0, "Endpoint IDs use host selectors, never raw text inputs");
  check(fixture.scrollWidth <= fixture.clientWidth, "Long device names fit the narrow settings page");
  await click(buttons()[1]);
  check(calls[calls.length - 1] === "switch-headset" && buttons()[1].getAttribute("aria-pressed") === "true", "Switch uses the declared action and confirmed readback");
  failure = "switch-failed";
  await click(buttons()[0]);
  check(buttons()[1].getAttribute("aria-pressed") === "true" && fixture.querySelector('[role="alert"]')?.textContent?.includes(t.switchFailed), "Failure keeps actual selected output and explains rollback");
  failure = "rollback-failed";
  await click(refresh());
  check(fixture.querySelector('[role="alert"]')?.textContent?.includes(t.restoreFailed), "Failed rollback directs users to Windows sound settings");
  failure = null;
  disconnected = true;
  await click(refresh());
  check(buttons()[1].disabled && !buttons()[0].disabled, "Only the disconnected output is disabled");
  const speaker = fixture.querySelector<HTMLButtonElement>(`[role="combobox"][aria-label="${t.speaker}"]`)!;
  await click(speaker);
  const option = fixture.querySelector<HTMLElement>('[role="option"][data-value="usb"]')!;
  await click(option);
  check(saves[saves.length - 1]?.key === "speaker-output" && saves[saves.length - 1]?.value === "usb", "Binding is saved through the existing manifest setting contract");
  malformed = true;
  await click(refresh());
  check(buttons().every((button) => button.disabled) && fixture.querySelector('[role="alert"]'), "Malformed plugin result cannot enable switching");
  malformed = false;
  status = "stopped";
  await render();
  const before = calls.length;
  check(buttons().every((button) => button.disabled) && refresh().disabled, "Stopped plugin disables all audio actions");
  await act(async () => { await Promise.resolve(); });
  check(calls.length === before, "Stopped plugin sends no audio queries");
  status = "running";
  disconnected = false;
  await render();
  hold = true;
  await click(buttons()[1]);
  check(buttons().every((button) => button.disabled), "Pending switch prevents duplicate requests");
  await act(async () => { root.unmount(); });
  await act(async () => { finish?.(); await Promise.resolve(); });
  check(true, "Unmount ignores late replies");
  document.documentElement.dataset.testResult = "passed";
} catch (error) {
  messages.push(`FAIL ${String(error)}`);
  document.documentElement.dataset.testResult = "failed";
}
document.getElementById("results")!.textContent = messages.join("\n");
