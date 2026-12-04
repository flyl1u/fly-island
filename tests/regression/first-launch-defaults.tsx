import { initializeFirstLaunchDefaults } from "../../src/windows/island/initializeDefaults";
import { FIRST_LAUNCH_SETTINGS } from "../../src/features/appearance";
import { loadSettings, MUSIC_PAGE_STYLE_MIGRATION_KEY, STORAGE_KEY } from "../../src/features/appearance/storage";
import { isFirstLaunch } from "../../src/features/onboarding/firstLaunch";
import { FIRST_LAUNCH_DEFAULTS_KEY } from "../../src/features/onboarding/storage";
import "../../src/styles/tokens.css";

// Keep the browser's real storage intact; both startup calls share this test-only profile.
let values = new Map<string, string>();
const descriptor = Object.getOwnPropertyDescriptor(window, "localStorage");
const memoryStorage: Storage = {
  get length() { return values.size; },
  key: index => [...values.keys()][index] ?? null,
  getItem: key => values.get(key) ?? null,
  setItem: (key, value) => { values.set(key, String(value)); },
  removeItem: key => { values.delete(key); },
  clear: () => { values.clear(); },
};
Object.defineProperty(window, "localStorage", { configurable: true, value: memoryStorage });
const sorted = (map: Map<string, string>) => JSON.stringify([...map].sort(([a], [b]) => a.localeCompare(b)));
const parseObject = (text: string | undefined): Record<string, unknown> | null => {
  try {
    const value: unknown = JSON.parse(text ?? "");
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
};
const results: string[] = [];
const check = (condition: boolean, label: string) => {
  results.push(`${condition ? "PASS" : "FAIL"} ${label}`);
  if (!condition) throw new Error(label);
};

try {
  check(Boolean(navigator.locks), "shared browser lock is available");
  await Promise.all([initializeFirstLaunchDefaults(false), initializeFirstLaunchDefaults(true)]);
  check(values.get(FIRST_LAUNCH_DEFAULTS_KEY) === "complete", "translation-first startup finishes once");
  check(isFirstLaunch(), "main retains welcome content after another window seeds preferences");
  check(JSON.stringify(loadSettings()) === JSON.stringify(FIRST_LAUNCH_SETTINGS), "fresh settings survive normalization and migrations");
  check(values.get("fly-island-wechat-message-preview-enabled") === "false", "WeChat content stays disabled");
  check(JSON.parse(values.get("fly-island-translation-settings") ?? "null").shortcut === "Alt+V", "translation uses captured shortcut");
  check(JSON.parse(values.get("fly-island-translation-settings") ?? "null").provider === "mymemory", "translation starts on keyless MyMemory");
  check(loadSettings().agentQuotaSources.join() === "claudeCode,codex,dsh,antigravity", "Claude, Codex, DSH and Antigravity quota rings start on");
  check(JSON.parse(values.get("fly-island-native-plugins") ?? "[]").includes("antigravity"), "the Antigravity plugin comes installed for its quota ring");

  values.set("fly-island-settings", '{"todoTimerEnabled":false}');
  values.set("fly-island-wechat-message-preview-enabled", "true");
  const changed = JSON.stringify([...values]);
  await initializeFirstLaunchDefaults(true);
  check(JSON.stringify([...values]) === changed, "later user choices survive restart");

  for (const entries of [
    [["fly-island-settings", '{"todoTimerEnabled":false}']],
    [["fly-island-settings", "{broken"]],
    [["fly-island-todos", "[]"]],
    [["fly-island-locale", "en"]],
    [["fly-island-wechat-message-preview-enabled", "true"]],
  ]) {
    values = new Map(entries.map(([key, value]) => [key, value]));
    // No new-user seeding. The one-time music page style migration still runs for existing
    // profiles by design (unit-tested in music-page-style.test.mjs): it sets its marker and,
    // in a readable settings object, the vinyl style, keeping every other field.
    const expected = new Map(values);
    const saved = parseObject(values.get(STORAGE_KEY));
    if (saved) expected.set(STORAGE_KEY, JSON.stringify({ ...saved, musicPageStyle: FIRST_LAUNCH_SETTINGS.musicPageStyle }));
    expected.set(MUSIC_PAGE_STYLE_MIGRATION_KEY, "1");
    await initializeFirstLaunchDefaults(true);
    check(sorted(values) === sorted(expected), `existing profile only gets the music style migration: ${entries[0][0]}`);
  }
  check(loadSettings().todoTimerEnabled === false, "old missing timer field retains compatibility default");
  document.documentElement.dataset.testResult = "passed";
} catch (error) {
  results.push(`FAIL ${String(error)}`);
  document.documentElement.dataset.testResult = "failed";
} finally {
  if (descriptor) Object.defineProperty(window, "localStorage", descriptor);
  const output = document.getElementById("results");
  if (output) output.textContent = results.join("\n");
}
