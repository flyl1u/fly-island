import assert from "node:assert/strict";
import { test } from "node:test";
import { quotaSources, quotaSourceSelected, withQuotaSource } from "../../src/features/agent-status/quotaSelection.ts";
import { normalizeSettings } from "../../src/features/appearance/settings.ts";
import { EMPTY_USAGES, filterQuotaUsages, usageLineCount } from "../../src/features/agent-status/usage.ts";
import { BUILTIN_TOOLS, pluginToolAnchor, pluginSettingSection, hookRepairTarget, sourceManifestSetting } from "../../src/windows/settings/agentToolPlacement.ts";
import { toolBadge } from "../../src/windows/settings/agentToolStatus.ts";
import { settingsCategoryFor } from "../../src/windows/settings/categories.ts";

test("MiniMax defaults on for old settings without changing the existing ring choices or source fields", () => {
  const old = normalizeSettings({ agentQuotaSources: [], agentShowAntigravity: false, agentShowClaudeCode: false });
  assert.equal(old.agentShowMinimaxQuota, true);
  assert.deepEqual(quotaSources(old), ["minimax"]);
  const minimaxOff = withQuotaSource(old, "minimax", false);
  assert.equal(quotaSourceSelected(minimaxOff, "minimax"), false);
  assert.deepEqual(minimaxOff.agentQuotaSources, []);
  assert.equal(minimaxOff.agentShowClaudeCode, false);
  const codexOn = withQuotaSource(minimaxOff, "codex", true);
  assert.deepEqual(quotaSources(codexOn), ["codex"]);
  assert.deepEqual(normalizeSettings(JSON.parse(JSON.stringify(codexOn))), codexOn);
});

test("MiniMax's ring is filtered in the same selection as native rings, not other plugin quotas", () => {
  const minimax = { id: "minimax/plan", label: "MiniMax" };
  const other = { id: "other/minimax", label: "Other" };
  const usages = { ...EMPTY_USAGES, plugins: [minimax, other] };
  assert.deepEqual(filterQuotaUsages(usages, ["minimax"]).plugins, [minimax, other]);
  assert.deepEqual(filterQuotaUsages(usages, []).plugins, [other]);
  assert.equal(usageLineCount(filterQuotaUsages({ ...EMPTY_USAGES, plugins: [minimax] }, [])), 0);
  assert.equal(usageLineCount(filterQuotaUsages({ ...EMPTY_USAGES, plugins: [minimax] }, ["minimax"])), 1);
  assert.equal(usageLineCount(filterQuotaUsages(EMPTY_USAGES, ["minimax"])), 0, "uninstalled/no published quota does not reserve a blank row");
  assert.deepEqual(filterQuotaUsages(usages, ["codex", "minimax"]).enabledSources, ["codex"]);
});

test("the host, not manifest v1, assigns sections and keeps source controls unique", () => {
  assert.deepEqual(BUILTIN_TOOLS.map((tool) => tool.id), ["claudeCode", "codex", "dsh", "workbuddy"]);
  for (const key of ["region", "api_key", "interval"]) assert.equal(pluginSettingSection("minimax", key), "connection");
  assert.equal(pluginSettingSection("minimax", "language"), "reminders");
  for (const key of ["interval", "keep"]) assert.equal(pluginSettingSection("doubao-sessions", key), "sessions");
  assert.equal(pluginSettingSection("doubao-sessions", "notify"), "reminders");
  const source = { key: "enabled", type: "toggle", default: true };
  assert.equal(sourceManifestSetting("doubao-sessions", [source]), source);
  assert.equal(sourceManifestSetting("hermes", [source]), undefined);
  assert.equal(pluginSettingSection("hermes", "interval"), "sessions");
  assert.notEqual(pluginToolAnchor({ id: "hermes", native: "hermes" }), pluginToolAnchor({ id: "hermes", external: {} }));
  assert.equal(settingsCategoryFor("agentConnect"), "agents");
  assert.equal(settingsCategoryFor("sounds"), "agents");
  assert.equal(hookRepairTarget(normalizeSettings({ agentShowClaudeCode: false })), "codex");
});

test("status badges represent real work and attention, not an idle plugin runtime", () => {
  assert.equal(toolBadge({ workbuddy: { status: "loginRequired" }, sessions: [{ phase: "running" }] }), "expired");
  assert.equal(toolBadge({ status: { phase: "stale" } }), "interrupted");
  assert.equal(toolBadge({ live: { status: "running", sessions: [] } }), undefined);
  assert.equal(toolBadge({ live: { status: "running", sessions: [{ status: "running" }] } }), "running");
  assert.equal(toolBadge({ live: { status: "failed", sessions: [] } }), "interrupted");
  assert.equal(toolBadge({ hook: "notInstalled" }), "disconnected");
  assert.equal(toolBadge({ hook: "notInstalled", sessions: [{ phase: "running" }] }), "running", "local sessions do not need hooks");
  assert.equal(toolBadge({ sessions: [{ phase: "running", closed: true }] }), undefined);
  assert.equal(toolBadge({ workbuddy: { status: "unavailable" } }), undefined);
});
