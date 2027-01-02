import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeScreenshotSettings,
  normalizeRecordingPreferences,
  DEFAULT_SCREENSHOT_SETTINGS,
  DEFAULT_RECORDING_PREFERENCES,
  SCREENSHOT_SETTINGS_KEY,
  loadScreenshotSettings,
  saveScreenshotSettings,
} from "../../src/features/screenshot/storage.ts";
import { normalizeNativePluginStates, saveNativePluginInstalled, saveNativePluginEnabled, NATIVE_PLUGINS_KEY } from "../../src/features/plugins/native/storage.ts";

test("missing or corrupted screenshot settings retain safe defaults", () => {
  for (const input of [null, [], 42, "invalid", { shortcut: " ", shortcutEnabled: 0, showHints: "false" }]) {
    assert.deepEqual(normalizeScreenshotSettings(input), DEFAULT_SCREENSHOT_SETTINGS);
  }
  assert.deepEqual(normalizeScreenshotSettings({ shortcut: " Ctrl+Shift+F9 ", showMagnifier: false, windowSnapping: false, showHints: false, recordingCopyToShelf: false, recording: true }),
    { ...DEFAULT_SCREENSHOT_SETTINGS, shortcut: "Ctrl+Shift+F9", showMagnifier: false, windowSnapping: false, showHints: false, recordingCopyToShelf: false });
});
test("old preferences acquire local actions without changing the installed global hotkey", () => {
  const settings = normalizeScreenshotSettings({ shortcut: "Ctrl+Shift+F9", actions: { undo: "Alt+Z", copy: 45, unused: "Ctrl+B" } });
  assert.equal(settings.shortcut, "Ctrl+Shift+F9");
  assert.equal(settings.actions.undo, "Alt+Z");
  assert.equal(settings.actions.copy, "Ctrl+C");
  assert.equal("unused" in settings.actions, false);
});
test("the remembered save folder survives reload and falls back to the system default when unusable", () => {
  assert.equal(DEFAULT_SCREENSHOT_SETTINGS.saveFolder, null, "a fresh install still saves through the system default");
  assert.equal(normalizeScreenshotSettings({ saveFolder: "D:\\Screenshots" }).saveFolder, "D:\\Screenshots");
  for (const input of [null, "", "   ", 42, "x".repeat(4097)]) {
    assert.equal(normalizeScreenshotSettings({ saveFolder: input }).saveFolder, null, `unusable value ${JSON.stringify(input)} resets to the default`);
  }
  const previous = globalThis.window;
  const values = new Map();
  globalThis.window = { localStorage: { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) } };
  try {
    assert.equal(saveScreenshotSettings({ ...DEFAULT_SCREENSHOT_SETTINGS, saveFolder: "D:\\Screenshots" }), true);
    assert.equal(loadScreenshotSettings().saveFolder, "D:\\Screenshots", "a chosen folder is the default for the next capture");
    assert.equal(saveScreenshotSettings({ ...loadScreenshotSettings(), saveFolder: null }), true);
    assert.equal(loadScreenshotSettings().saveFolder, null, "resetting returns to the system default");
  } finally {
    if (previous === undefined) delete globalThis.window; else globalThis.window = previous;
  }
});
test("screenshot installation and enable flags are independent of other plugins and preserve preferences", (t) => {
  const values = new Map([[NATIVE_PLUGINS_KEY, '["clockWeather"]']]);
  const previous = globalThis.window;
  globalThis.window = { localStorage: { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) } };
  t.after(() => { if (previous === undefined) delete globalThis.window; else globalThis.window = previous; });
  assert.equal(normalizeNativePluginStates(["clockWeather"]).enabled.screenshot, false);
  assert.equal(saveScreenshotSettings({ ...DEFAULT_SCREENSHOT_SETTINGS, shortcut: "Ctrl+Shift+F9" }), true);
  assert.equal(saveNativePluginInstalled("screenshot", true), true);
  assert.equal(saveNativePluginEnabled("screenshot", false), true);
  assert.equal(saveNativePluginInstalled("screenshot", false), true);
  assert.equal(values.get(NATIVE_PLUGINS_KEY), '["clockWeather"]');
  assert.equal(saveNativePluginInstalled("screenshot", true), true);
  assert.equal(loadScreenshotSettings().shortcut, "Ctrl+Shift+F9");
  values.set(SCREENSHOT_SETTINGS_KEY, "{invalid");
  assert.deepEqual(loadScreenshotSettings(), DEFAULT_SCREENSHOT_SETTINGS);
});

test("recording preferences default to original quality and persist valid last choices", () => {
  assert.equal(DEFAULT_RECORDING_PREFERENCES.quality, "original");
  assert.deepEqual(normalizeRecordingPreferences(undefined), DEFAULT_RECORDING_PREFERENCES);
  assert.deepEqual(normalizeRecordingPreferences({
    audio: "invalid",
    microphoneId: "   ",
    codec: "av1",
    fps: 120,
    quality: "ultra",
    delay: 5,
    maxMinutes: 99,
    cursor: "yes",
    highlight: 1,
    hideIsland: "true",
    gifWidth: 1000,
    gifFps: 24,
  }), DEFAULT_RECORDING_PREFERENCES);
  const custom = {
    audio: "both",
    microphoneId: "mic-usb-1",
    codec: "h265",
    fps: 60,
    quality: "standard",
    delay: 3,
    maxMinutes: 30,
    cursor: false,
    highlight: true,
    hideIsland: true,
    gifWidth: 640,
    gifFps: 15,
  };
  assert.deepEqual(normalizeRecordingPreferences(custom), custom);
  assert.deepEqual(
    normalizeScreenshotSettings({ recordingPreferences: custom }).recordingPreferences,
    custom,
  );
});
