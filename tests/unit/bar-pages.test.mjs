import assert from "node:assert/strict";
import test from "node:test";
import { visibleBarPages } from "../../src/features/appearance/barPages.ts";
import { FIRST_LAUNCH_SETTINGS, DEFAULT_SETTINGS } from "../../src/features/appearance/settingsDefaults.ts";
import { normalizeSettings } from "../../src/features/appearance/settings.ts";
import { isBatteryFullForBar } from "../../src/features/battery/fullCharge.ts";
import { hasTranslationShortcut } from "../../src/features/translation/storage.ts";
import { wheelPageOrder } from "../../src/windows/island/wheelPages.ts";

const features = { todo: true, music: true, clipboard: true, shelf: true, translation: true,
  battery: true, forecast: true, agents: true, qq: true };
const battery = { percent: 80, pluggedIn: true, charging: false, secondsRemaining: null, details: null };
const state = { available: features, battery, shelfCount: 0, translationShortcutAvailable: true, collapsedWeatherVisible: true };
const normal = ["todo", "music", "clipboard", "shelf", "translation", "battery", "forecast"];
const skinny = ["todo", "music", "clipboard", "qq"];
const withDot = (dot) => [...skinny.slice(0, -1), dot, "qq"];

test("first launch hides conditional entries, older profiles keep every previously available page", () => {
  assert.deepEqual(visibleBarPages(FIRST_LAUNCH_SETTINGS, state), skinny);
  assert.deepEqual(visibleBarPages(normalizeSettings({}), state), normal);
  assert.equal(DEFAULT_SETTINGS.batteryHideWhenFull, true, "old collapsed-readout preference is unchanged");
  assert.deepEqual(normalizeSettings(FIRST_LAUNCH_SETTINGS), FIRST_LAUNCH_SETTINGS);
  const preferences = { translationShowInBar: false, fileShelfBarMode: "whenFiles", batteryHideWhenFullInBar: true, weatherShowInBar: false };
  const chosen = normalizeSettings(JSON.parse(JSON.stringify({ ...DEFAULT_SETTINGS, ...preferences })));
  for (const [key, value] of Object.entries(preferences)) assert.equal(chosen[key], value);
  const invalid = normalizeSettings({ translationShowInBar: null, fileShelfBarMode: "unknown", batteryHideWhenFullInBar: 1, weatherShowInBar: "false" });
  for (const key of Object.keys(preferences)) assert.equal(invalid[key], DEFAULT_SETTINGS[key]);
});

test("translation remains reachable if no enabled shortcut, for both translation targets", () => {
  for (const shortcut of [{ shortcutEnabled: false, shortcut: "Alt+V" }, { shortcutEnabled: true, shortcut: "" },
    { shortcutEnabled: true, shortcut: "  " }]) {
    assert.equal(hasTranslationShortcut(shortcut), false);
    assert.deepEqual(visibleBarPages(FIRST_LAUNCH_SETTINGS, { ...state, translationShortcutAvailable: hasTranslationShortcut(shortcut) }),
      withDot("translation"));
  }
  assert.equal(hasTranslationShortcut({ shortcutEnabled: true, shortcut: "Alt+V" }), true);
  assert.ok(!visibleBarPages(FIRST_LAUNCH_SETTINGS, { ...state, available: { ...features, translation: false }, translationShortcutAvailable: false }).includes("translation"));
  const bar = visibleBarPages(FIRST_LAUNCH_SETTINGS, { ...state, translationShortcutAvailable: false });
  assert.ok(!wheelPageOrder(bar, { ...features, translation: false }, false).includes("translation"), "external window is not a wheel page");
  assert.ok(wheelPageOrder(bar, features, false).includes("translation"));
});

test("shelf is visible when it has files, and stays visible while its empty page is being viewed", () => {
  assert.deepEqual(visibleBarPages(FIRST_LAUNCH_SETTINGS, { ...state, shelfCount: 1 }), withDot("shelf"));
  assert.deepEqual(visibleBarPages(FIRST_LAUNCH_SETTINGS, { ...state, activePage: "shelf" }), withDot("shelf"));
  assert.deepEqual(visibleBarPages(FIRST_LAUNCH_SETTINGS, { ...state, activePage: "todo" }), skinny);
  assert.deepEqual(visibleBarPages(FIRST_LAUNCH_SETTINGS, { ...state, shelfCount: 1, available: { ...features, shelf: false } }), skinny);
});

test("full charge includes idle charge limits but not unplugged or unknown AC states", () => {
  for (const pluggedIn of [null, false, true]) {
    for (const charging of [null, false, true]) {
      for (const percent of [null, 0, 79, 80, 99, 100]) {
        const expected = pluggedIn === true && (percent === 100 || (charging === false && percent !== null && percent >= 80));
        const reading = { ...battery, pluggedIn, charging, percent };
        assert.equal(isBatteryFullForBar(reading), expected, JSON.stringify(reading));
        assert.equal(visibleBarPages(FIRST_LAUNCH_SETTINGS, { ...state, battery: reading }).includes("battery"), !expected);
      }
    }
  }
  assert.equal(isBatteryFullForBar(null), false);
});

test("weather falls back only for an enabled forecast without a visible collapsed button", () => {
  assert.deepEqual(visibleBarPages(FIRST_LAUNCH_SETTINGS, { ...state, collapsedWeatherVisible: false }), withDot("forecast"));
  assert.deepEqual(visibleBarPages(FIRST_LAUNCH_SETTINGS, { ...state, available: { ...features, forecast: false }, collapsedWeatherVisible: false }), skinny);
});

test("wheel follows visible entries rather than all configured pages", () => {
  const pages = visibleBarPages(FIRST_LAUNCH_SETTINGS, state);
  assert.deepEqual(wheelPageOrder(pages, features, false), ["agents", ...skinny]);
  assert.deepEqual(wheelPageOrder(pages, features, true), ["agents", "todo", "music", "qq"]);
});
