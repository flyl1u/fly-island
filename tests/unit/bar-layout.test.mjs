import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS, FIRST_LAUNCH_SETTINGS } from "../../src/features/appearance/settingsDefaults.ts";
import { normalizeSettings } from "../../src/features/appearance/settings.ts";
import { isConditionalBarPage, movePageBar, pageBarLayout, reorderPageBar } from "../../src/features/appearance/barLayout.ts";
import { barPluginPagesFrom } from "../../src/features/appearance/barRegistry.ts";
import { pluginPagesFrom } from "../../src/windows/island/features.ts";
import { wheelPageOrder } from "../../src/windows/island/wheelPages.ts";

const plugin = (id, enabled = true) => ({ enabled, manifest: { id, name: { "zh-CN": id, en: id }, contributes: ["panel"], panel: { icon: "puzzle" } } });
const installed = { z: plugin("z"), a: plugin("a"), disabled: plugin("disabled", false) };
const registry = { native: ["battery", "forecast"], plugins: barPluginPagesFrom(installed), ready: true, hasPluginMessages: false };
const features = { agents: true, todo: true, music: true, clipboard: true, shelf: true, translation: true, battery: true,
  forecast: true, qq: true, wechat: false, qqMail: false, pluginPages: pluginPagesFrom(installed, {}) };
const state = { available: { ...features, "plugin:a": true, "plugin:z": true }, registry, battery: { percent: 80, pluggedIn: true, charging: false },
  shelfCount: 0, collapsedWeatherVisible: true, translationShortcutAvailable: true };
const oldVisible = ["todo", "music", "clipboard", "shelf", "translation", "battery", "forecast", "plugin:a", "plugin:z", "qq"];
const assign = (settings, layout) => ({ ...settings, pageOrder: layout.pageOrder, pageDrawer: layout.pageDrawer });

test("native plugin pages with CamelCase ids survive layout normalization", () => {
  const normalized = normalizeSettings({ pageOrder: ["plugin:quickLinks", "plugin:externalStorage"] });
  assert.ok(normalized.pageOrder.includes("plugin:quickLinks"));
  assert.ok(normalized.pageOrder.includes("plugin:externalStorage"));
});

test("all profiles default to unlimited and an empty drawer; configured layout is normalized", () => {
  for (const settings of [DEFAULT_SETTINGS, FIRST_LAUNCH_SETTINGS, normalizeSettings({})]) {
    assert.equal(settings.barMaxIcons, null);
    assert.deepEqual(settings.pageDrawer, []);
  }
  const chosen = normalizeSettings({ pageOrder: ["music", "qq", "todo", "plugin:keep", "plugin:bad..id"], pageDrawer: ["todo", "battery", "todo", "plugin:keep", "unknown", "agents"], barMaxIcons: 4 });
  assert.equal(chosen.barMaxIcons, 4);
  assert.deepEqual(chosen.pageDrawer, ["todo", "battery", "plugin:keep"]);
  assert.deepEqual(chosen.pageOrder, ["music", "qq", "clipboard", "shelf", "translation", "history"]);
  assert.deepEqual(normalizeSettings(chosen), chosen);
  assert.equal(normalizeSettings({ barMaxIcons: 2 }).barMaxIcons, 3);
  assert.equal(normalizeSettings({ barMaxIcons: 100 }).barMaxIcons, 10);
  assert.equal(normalizeSettings({ barMaxIcons: "4" }).barMaxIcons, null);
});

test("legacy header order is exactly original draggable dots, original plugin order, then messages", () => {
  const old = normalizeSettings({ pageOrder: ["shelf", "todo", "music"] });
  const layout = pageBarLayout(old, state);
  const original = [...old.pageOrder.filter((page) => features[page]), ...features.pluginPages.map((p) => p.page), "qq"];
  assert.deepEqual(layout.bar, original);
  assert.deepEqual(layout.pageDrawer, []);
  assert.equal(layout.hasDrawer, false);
  assert.equal(layout.pageOrder.at(-1), "qq");
  assert.ok(layout.pageOrder.includes("plugin:disabled"), "a disabled installed page keeps its place");
  assert.ok(!layout.pageOrder.includes("offWorkCountdown"), "uninstalled native page is removed");
  assert.deepEqual(pageBarLayout(normalizeSettings(assign(old, layout)), state), layout);
});

test("limit moves the tail of enabled static entries to the FRONT of the saved drawer once", () => {
  const capped = { ...DEFAULT_SETTINGS, barMaxIcons: 4, pageDrawer: ["music"], pageOrder: DEFAULT_SETTINGS.pageOrder.filter((p) => p !== "music") };
  const layout = pageBarLayout(capped, state);
  assert.deepEqual(layout.bar, ["todo", "clipboard", "shelf", "translation"]);
  assert.deepEqual(layout.drawer, ["battery", "forecast", "plugin:a", "plugin:z", "qq", "music"]);
  assert.equal(layout.hasDrawer, true);
  const saved = assign(capped, layout);
  const reduced = pageBarLayout({ ...saved, barMaxIcons: 3 }, state);
  assert.deepEqual(reduced.bar, ["todo", "clipboard", "shelf"]);
  assert.deepEqual(reduced.drawer, ["translation", ...layout.drawer]);
  for (const limit of [6, 10, null]) {
    const enlarged = pageBarLayout({ ...saved, barMaxIcons: limit }, state);
    assert.deepEqual(enlarged.pageOrder, layout.pageOrder);
    assert.deepEqual(enlarged.pageDrawer, layout.pageDrawer);
    assert.equal(enlarged.hasDrawer, true);
  }
});

test("conditional entries never consume a slot and manual placement keeps their rules in both zones", () => {
  const settings = { ...FIRST_LAUNCH_SETTINGS, barMaxIcons: 3 };
  const active = { ...state, shelfCount: 1, battery: { ...state.battery, pluggedIn: false }, collapsedWeatherVisible: false, translationShortcutAvailable: false };
  const layout = pageBarLayout(settings, active);
  assert.deepEqual(layout.bar, ["todo", "music", "clipboard", "shelf", "translation", "battery", "forecast"]);
  assert.deepEqual(layout.drawer, ["qq", "plugin:a", "plugin:z"]);
  assert.deepEqual(layout.bar.filter((p) => isConditionalBarPage(p, settings)), ["shelf", "translation", "battery", "forecast"]);
  const moved = movePageBar(settings, active, layout, "shelf", "drawer", null);
  assert.equal(moved.pageDrawer.at(-1), "shelf");
  assert.ok(pageBarLayout(assign(settings, moved), active).drawer.includes("shelf"));
  const empty = pageBarLayout(assign(settings, moved), { ...active, shelfCount: 0 });
  assert.ok(!empty.drawer.includes("shelf") && empty.pageDrawer.includes("shelf"));
  assert.ok(pageBarLayout(assign(settings, moved), { ...active, shelfCount: 0, activePage: "shelf" }).drawer.includes("shelf"));
});

test("drag within a zone leaves hidden slots in place; dragging back inserts and evicts the last permanent page", () => {
  const settings = { ...DEFAULT_SETTINGS, barMaxIcons: 4 };
  const layout = pageBarLayout(settings, state);
  assert.deepEqual(layout.bar, oldVisible.slice(0, 4));
  const moved = movePageBar(settings, state, layout, "translation", "bar", "music");
  const next = pageBarLayout(assign(settings, moved), state);
  assert.deepEqual(next.bar, ["todo", "translation", "music", "clipboard"]);
  assert.equal(next.pageDrawer[0], "shelf");
  const back = movePageBar(settings, state, next, "translation", "drawer", null);
  assert.equal(back.pageDrawer.at(-1), "translation");
  assert.equal(pageBarLayout(assign(settings, back), state).bar.length, 3);
  const reordered = reorderPageBar(back, ["clipboard", "todo", "music", ...back.pageDrawer.slice().reverse()]);
  assert.ok(reordered.pageOrder.includes("history"), "hidden configured slot remains");
  assert.deepEqual(reordered.pageDrawer, back.pageDrawer.slice().reverse());
});

test("uninstall cleans both lists; new installs append at the end and overflow normally", () => {
  const settings = { ...DEFAULT_SETTINGS, barMaxIcons: 4 };
  const cap = pageBarLayout(settings, state);
  const saved = assign(settings, cap);
  const replaced = { ...state, registry: { ...registry, native: ["battery", "offWorkCountdown"], plugins: barPluginPagesFrom({ z: installed.z, fresh: plugin("fresh") }) },
    available: { ...state.available, forecast: false, "plugin:a": false, "plugin:fresh": true, offWorkCountdown: true } };
  const next = pageBarLayout(saved, replaced);
  for (const gone of ["plugin:a", "plugin:disabled", "forecast"]) assert.ok(!next.pageOrder.includes(gone) && !next.pageDrawer.includes(gone));
  assert.deepEqual(next.pageDrawer.slice(0, 2), ["offWorkCountdown", "plugin:fresh"]);
  const unlimited = pageBarLayout({ ...saved, barMaxIcons: null }, replaced);
  assert.deepEqual(unlimited.pageOrder.slice(-2), ["offWorkCountdown", "plugin:fresh"]);
  const pending = pageBarLayout(saved, { ...state, registry: { ...registry, plugins: null, ready: false } });
  assert.ok(pending.pageDrawer.includes("plugin:a"));
});

test("unlimited hides an empty drawer; wheel follows visible bar then drawer in its own order", () => {
  const cap = pageBarLayout({ ...DEFAULT_SETTINGS, barMaxIcons: 3 }, state);
  assert.equal(cap.hasDrawer, true);
  const saved = assign(DEFAULT_SETTINGS, cap);
  let layout = pageBarLayout({ ...saved, barMaxIcons: null }, state);
  assert.equal(layout.hasDrawer, true);
  const returned = { ...saved, pageOrder: [...cap.pageOrder, ...cap.pageDrawer], pageDrawer: [] };
  layout = pageBarLayout(returned, state);
  assert.equal(layout.hasDrawer, false);
  assert.deepEqual(wheelPageOrder([...cap.bar, ...cap.drawer], features, false), ["agents", ...cap.bar, ...cap.drawer]);
  assert.ok(!wheelPageOrder([...cap.bar, ...cap.drawer], { ...features, translation: false }, true).some((p) => p === "clipboard" || p === "translation"));
});
