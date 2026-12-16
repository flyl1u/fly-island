import assert from "node:assert/strict";
import { test } from "node:test";
import { NATIVE_PLUGINS, NATIVE_PLUGIN_IDS, PACKAGED_MARKET_PLUGINS } from "../../src/features/plugins/native/catalog.ts";
import { externalPlacement, fallbackPlacement, isPluginPage, placedPlugins, pluginsOnPage, standalonePages } from "../../src/features/plugins/placement.ts";

const none = Object.fromEntries(NATIVE_PLUGIN_IDS.map((id) => [id, false]));
const plugin = (id, contributes = ["panel"], enabled = true) => ({ enabled, manifest: { id, contributes } });
const page = (list, id) => list.find((item) => item.id === id);

test("every catalog plugin declares where its settings go, or that it has none", () => {
  for (const entry of [...NATIVE_PLUGINS, ...PACKAGED_MARKET_PLUGINS]) {
    assert.ok("settings" in entry, entry.id);
    if (entry.settings) assert.match(entry.settings.placement, /^(standalone|agentTools|messages|music)$/, entry.id);
  }
});

test("built-in plugins go by their kind of feature", () => {
  const placed = placedPlugins(Object.fromEntries(NATIVE_PLUGIN_IDS.map((id) => [id, true])), {});
  for (const id of ["dingtalk", "feishu", "wecom"]) assert.equal(page(placed, id).category, "messages", id);
  for (const id of ["cursor", "kimiCode", "codebuddy", "antigravity", "zcode", "hermes"]) assert.equal(page(placed, id).category, "agents", id);
  assert.equal(page(placed, "clockWeather").category, "clockWeather");
  assert.equal(page(placed, "battery").category, "battery");
  assert.equal(page(placed, "calendarMarks"), undefined);
  assert.equal(page(placed, "appleMusicLyrics").category, "music");
  assert.equal(page(placed, "relay").category, "agents");
  assert.deepEqual(standalonePages(placed).map((item) => item.id), ["centeredClock", "window-topmost", "screenshot", "clockWeather", "battery", "offWorkCountdown", "externalStorage", "quickLinks"]);
});

test("packaged plugins get their own page or an Agent group", () => {
  const installed = Object.fromEntries(["minimax", "device-battery", "eye-care"].map((id) => [id, plugin(id)]));
  const placed = placedPlugins(none, installed);
  assert.deepEqual(standalonePages(placed).map((item) => item.category), ["devices", "plugin:eye-care"]);
  assert.equal(page(placed, "minimax").category, "agents");
  assert.equal(page(placed, "minimax").actionsCategory, "agents");
  assert.deepEqual(pluginsOnPage(placed, "agentConnect"), []);
  assert.deepEqual(pluginsOnPage(placed, "agents").map((item) => item.id), ["minimax"]);
});

test("a plugin that is off or absent has no page", () => {
  assert.deepEqual(placedPlugins(none, { "eye-care": plugin("eye-care", ["panel"], false) }), []);
  assert.deepEqual(placedPlugins(none, {}), []);
});

test("installed AI tools stay in their shared page while off; other disabled plugins stay out", () => {
  const placed = placedPlugins(none, {
    minimax: plugin("minimax", ["quota"], false), "eye-care": plugin("eye-care", ["panel"], false),
  }, { ...none, cursor: true, dingtalk: true });
  assert.deepEqual(pluginsOnPage(placed, "agents").map((item) => item.id), ["cursor", "minimax"]);
  assert.deepEqual(pluginsOnPage(placed, "messages"), []);
  assert.deepEqual(standalonePages(placed), []);
});

test("wireless battery remains a standalone device feature when it also sends alerts", () => {
  const installed = { "wireless-battery": plugin("wireless-battery", ["panel", "notifications"]) };
  const placed = placedPlugins(none, installed);
  assert.equal(externalPlacement("wireless-battery", installed["wireless-battery"].manifest).placement, "standalone");
  assert.equal(page(placed, "wireless-battery").category, "plugin:wireless-battery");
  assert.deepEqual(pluginsOnPage(placed, "messages"), []);
  assert.deepEqual(placedPlugins(none, { "wireless-battery": plugin("wireless-battery", ["panel", "notifications"], false) }), []);
});

test("a plugin outside the catalog goes by what it contributes", () => {
  assert.equal(fallbackPlacement({ contributes: ["quota", "notifications"] }).placement, "agentTools");
  assert.equal(fallbackPlacement({ contributes: ["sessions"] }).placement, "agentTools");
  assert.equal(fallbackPlacement({ contributes: ["notifications"] }).placement, "messages");
  assert.equal(fallbackPlacement({ contributes: ["panel"] }).placement, "standalone");
  assert.equal(externalPlacement("eye-care", { contributes: ["quota"] }).placement, "standalone");
  const placed = placedPlugins(none, { "zeta-tool": plugin("zeta-tool"), "alpha-tool": plugin("alpha-tool") });
  assert.deepEqual(placed.map((item) => item.category), ["plugin:alpha-tool", "plugin:zeta-tool"]);
});

test("pages that exist only for a plugin are told apart from the fixed ones", () => {
  for (const name of ["clockWeather", "devices", "plugin:eye-care"]) assert.ok(isPluginPage(name), name);
  for (const name of ["agents", "agentConnect", "messages", "plugins", "general"]) assert.equal(isPluginPage(name), false, name);
});
