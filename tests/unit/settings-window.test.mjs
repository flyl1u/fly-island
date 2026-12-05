import assert from "node:assert/strict";
import test from "node:test";
import { isTransferableKey } from "../../src/features/config-transfer/format.ts";
import { LEGACY_SETTINGS_UI_KEY, loadLegacySettingsUi, saveLegacySettingsUi } from "../../src/windows/settings/legacyUi.ts";
import { DETACHED_SETTINGS_STORAGE_KEY, isFreshPositionReset, loadDetachedSettings, parsePanelPreview, requestSettingsFocus, SETTINGS_FOCUS_STORAGE_KEY, takeFocusRequest } from "../../src/windows/settings/storage.ts";

test("plugin focus requests use the existing one-shot storage contract and expire", () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  const values = new Map();
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  } } });
  try {
    requestSettingsFocus("plugin:wireless-battery");
    assert.equal(takeFocusRequest(), "plugin:wireless-battery");
    assert.equal(takeFocusRequest(), null);
    requestSettingsFocus("devices");
    assert.equal(takeFocusRequest(), "devices");
    for (const [section, requestedAt] of [["plugin:wireless-battery", Date.now() - 20_000], ["plugin:", Date.now()], ["plugin:bad/id", Date.now()], [42, Date.now()]]) {
      values.set(SETTINGS_FOCUS_STORAGE_KEY, JSON.stringify({ section, requestedAt }));
      assert.equal(takeFocusRequest(), null);
      assert.equal(values.has(SETTINGS_FOCUS_STORAGE_KEY), false);
    }
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "window", descriptor);
    else delete globalThis.window;
  }
});

test("settings default to a separate window and keep an explicit embedded preference", () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  const values = new Map();
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: { getItem: key => values.get(key) ?? null } } });
  try {
    assert.equal(loadDetachedSettings(), true);
    values.set(DETACHED_SETTINGS_STORAGE_KEY, "false");
    assert.equal(loadDetachedSettings(), false);
    values.set(DETACHED_SETTINGS_STORAGE_KEY, "true");
    assert.equal(loadDetachedSettings(), true);
    values.set(DETACHED_SETTINGS_STORAGE_KEY, "broken");
    assert.equal(loadDetachedSettings(), true);
    Object.defineProperty(globalThis, "window", { configurable: true, get: () => { throw new Error("Storage unavailable"); } });
    assert.equal(loadDetachedSettings(), true);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "window", descriptor);
    else delete globalThis.window;
  }
});

test("panel preview requests are read only while fresh and well formed", () => {
  const now = 10_000;
  const request = (mode, requestedAt = now - 100) => JSON.stringify({ mode, requestedAt });

  assert.deepEqual(parsePanelPreview(request("expanded"), now), { mode: "expanded" });
  assert.deepEqual(parsePanelPreview(request("collapsed"), now), { mode: "collapsed" });
  // A request left over from an earlier session must not open the island.
  assert.equal(parsePanelPreview(request("expanded", now - 5_000), now), null);
  assert.deepEqual(parsePanelPreview(request("tucked"), now), { mode: "tucked" });
  assert.equal(parsePanelPreview(JSON.stringify({ mode: "expanded" }), now), null);
  assert.equal(parsePanelPreview("{broken", now), null);
  assert.equal(parsePanelPreview(null, now), null);
});

test("position reset requests count only while fresh and well formed", () => {
  const now = 10_000;
  assert.equal(isFreshPositionReset(JSON.stringify({ requestedAt: now - 100 }), now), true);
  // A request left over from an earlier session must not move the island.
  assert.equal(isFreshPositionReset(JSON.stringify({ requestedAt: now - 6_000 }), now), false);
  assert.equal(isFreshPositionReset(JSON.stringify({}), now), false);
  assert.equal(isFreshPositionReset("{broken", now), false);
  assert.equal(isFreshPositionReset(null, now), false);
});

test("classic settings icons default off, persist string booleans and transfer with backups", () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  const values = new Map();
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      localStorage: {
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, String(value)),
      },
    },
  });
  try {
    assert.equal(loadLegacySettingsUi(), false);
    assert.equal(saveLegacySettingsUi(true), true);
    assert.equal(values.get(LEGACY_SETTINGS_UI_KEY), "true");
    assert.equal(loadLegacySettingsUi(), true);
    assert.equal(saveLegacySettingsUi(false), true);
    assert.equal(values.get(LEGACY_SETTINGS_UI_KEY), "false");
    assert.equal(loadLegacySettingsUi(), false);
    values.set(LEGACY_SETTINGS_UI_KEY, "broken");
    assert.equal(loadLegacySettingsUi(), false);
    assert.equal(isTransferableKey(LEGACY_SETTINGS_UI_KEY), true);
    Object.defineProperty(globalThis, "window", { configurable: true, get: () => { throw new Error("Storage unavailable"); } });
    assert.equal(loadLegacySettingsUi(), false);
    assert.equal(saveLegacySettingsUi(true), false);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "window", descriptor);
    else delete globalThis.window;
  }
});
