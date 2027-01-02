import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_SETTINGS,
  normalizeTranslationSettings,
} from "../../src/features/translation/storage.ts";
import { directionChoices, makeDirection } from "../../src/features/translation/directions.ts";

test("settings saved before providers existed keep DeepSeek and their shortcut and direction", () => {
  assert.deepEqual(normalizeTranslationSettings({ shortcut: "Ctrl+Q", direction: "en-zh" }), {
    shortcut: "Ctrl+Q",
    shortcutEnabled: true,
    direction: "en-zh",
    provider: "deepseek",
    customBaseUrl: "",
    models: {},
    pasteClipboardOnOpen: true,
    autoTranslate: false,
  });
  assert.deepEqual(normalizeTranslationSettings(null), DEFAULT_SETTINGS);
  assert.equal(DEFAULT_SETTINGS.provider, "mymemory");
  assert.equal(normalizeTranslationSettings({ shortcut: "Alt+Space" }).shortcut, "Ctrl+Shift+F");
  assert.equal(normalizeTranslationSettings({ shortcut: "Alt+C" }).shortcut, "Ctrl+Shift+F");
});

test("the shortcut switch stays on unless turned off, and keyless services are known", async () => {
  assert.equal(normalizeTranslationSettings({ shortcutEnabled: false }).shortcutEnabled, false);
  assert.equal(normalizeTranslationSettings({ shortcutEnabled: "no" }).shortcutEnabled, true);
  const { isKeylessTranslationProvider, isTranslationProvider } = await import("../../src/features/translation/providers.ts");
  assert.equal(isTranslationProvider("google"), true);
  assert.equal(isKeylessTranslationProvider("mymemory"), true);
  assert.equal(isKeylessTranslationProvider("deepseek"), false);
  assert.equal(normalizeTranslationSettings({ provider: "google" }).provider, "google");
});

test("provider, custom base URL and per-provider models are kept when valid", () => {
  const settings = normalizeTranslationSettings({
    provider: "custom",
    customBaseUrl: "http://localhost:11434/v1",
    models: { custom: "qwen3:8b", volcengine: "ep-123", baidu: "x", openai: 4 },
  });
  assert.equal(settings.provider, "custom");
  assert.equal(settings.customBaseUrl, "http://localhost:11434/v1");
  assert.deepEqual(settings.models, { custom: "qwen3:8b", volcengine: "ep-123" });
  assert.equal(normalizeTranslationSettings({ provider: "baidu" }).provider, "deepseek");
  assert.equal(normalizeTranslationSettings({ provider: "siliconflow" }).provider, "siliconflow");
  assert.deepEqual(normalizeTranslationSettings({ models: "x" }).models, {});
});

test("clipboard fill is a switch again, on unless turned off, while auto-translate stays off for good", () => {
  assert.equal(normalizeTranslationSettings({ pasteClipboardOnOpen: true }).pasteClipboardOnOpen, true);
  assert.equal(normalizeTranslationSettings({ pasteClipboardOnOpen: false }).pasteClipboardOnOpen, false);
  // Saved before the switch came back: opening used to always paste, so it stays on.
  assert.equal(normalizeTranslationSettings({}).pasteClipboardOnOpen, true);
  assert.equal(normalizeTranslationSettings({ pasteClipboardOnOpen: "yes" }).pasteClipboardOnOpen, true);
  assert.equal(normalizeTranslationSettings({ autoTranslate: true }).autoTranslate, false);
  assert.equal(normalizeTranslationSettings({ autoTranslate: "yes" }).autoTranslate, false);
});

test("source and target selections persist independently and legacy pairs still populate both selectors", () => {
  assert.deepEqual(directionChoices("en-zh"), ["en", "zh-CN"]);
  assert.deepEqual(directionChoices("ja-en"), ["ja", "en"]);
  assert.deepEqual(directionChoices("auto"), ["auto", "auto"]);
  const pair = makeDirection("zh-TW", "ja");
  assert.equal(normalizeTranslationSettings({ direction: pair }).direction, "zh-TW/ja");
  assert.deepEqual(directionChoices(pair), ["zh-TW", "ja"]);
  assert.equal(normalizeTranslationSettings({ direction: "xx/ja" }).direction, "auto");
});
