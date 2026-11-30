import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_SETTINGS,
  normalizeTranslationSettings,
} from "../../src/features/translation/storage.ts";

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
  assert.equal(DEFAULT_SETTINGS.provider, "siliconflow");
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

test("Spanish directions are kept and unknown ones fall back to auto", () => {
  assert.equal(normalizeTranslationSettings({ direction: "es-en" }).direction, "es-en");
  assert.equal(normalizeTranslationSettings({ direction: "en-es" }).direction, "en-es");
  assert.equal(normalizeTranslationSettings({ direction: "zh-en" }).direction, "zh-en");
  assert.equal(normalizeTranslationSettings({ direction: "fr-en" }).direction, "auto");
});

test("clipboard fill stays on and auto-translate off: they are no longer settings", () => {
  const settings = normalizeTranslationSettings({ pasteClipboardOnOpen: false, autoTranslate: true });
  assert.equal(settings.pasteClipboardOnOpen, true);
  assert.equal(settings.autoTranslate, false);
  assert.equal(normalizeTranslationSettings({ autoTranslate: "yes" }).autoTranslate, false);
});
