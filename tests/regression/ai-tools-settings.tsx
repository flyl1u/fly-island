// Real SettingsWindow and Agent quota display, with the native commands mocked as in settings.html.
import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { emit } from "@tauri-apps/api/event";
import "../../src/styles/tokens.css";
import "../../src/styles/fonts.css";
import "../../src/styles/base.css";
import { I18nProvider, LOCALE_STORAGE_KEY, TRANSLATIONS } from "../../src/i18n";
import { SettingsWindow } from "../../src/windows/settings/SettingsWindow";
import { AgentQuotaRings } from "../../src/features/agent-status/AgentQuotaRings";
import { useIslandAgents } from "../../src/windows/island/useIslandAgents";
import { loadSettings } from "../../src/features/appearance/storage";
import type { AgentHooksState, AgentStatusSnapshot } from "../../src/features/agent-status/api";
import type { IslandSettings } from "../../src/features/appearance/types";
import type { InstalledPlugin, PluginManifest, PluginsSnapshot } from "../../src/features/plugins/api";
import { PLUGINS_EVENT } from "../../src/features/plugins/api";
import { NATIVE_PLUGINS_KEY, DISABLED_NATIVE_PLUGINS_KEY } from "../../src/features/plugins/native/storage";
import minimax from "../../plugins/minimax/fly-island-plugin.json";
import doubao from "../../plugins/doubao-sessions/fly-island-plugin.json";
import { commands, pluginMock, setMockWorkbuddy } from "./settingsMocks";

const query = new URLSearchParams(location.search);
const automated = query.has("test");
const locale = query.get("locale") === "en" ? "en" : "zh-CN";
const theme = query.get("theme") === "light" ? "light" : "dark";
const text = TRANSLATIONS[locale].settings;
Object.assign(globalThis, { isTauri: true, IS_REACT_ACT_ENVIRONMENT: automated });
const original = new Map(Object.entries(localStorage).filter(([key]) => key.startsWith("fly-island-")));
const restore = () => {
  for (const key of Object.keys(localStorage).filter((key) => key.startsWith("fly-island-"))) if (!original.has(key)) localStorage.removeItem(key);
  for (const [key, value] of original) localStorage.setItem(key, value);
};
window.addEventListener("beforeunload", restore);
localStorage.setItem(LOCALE_STORAGE_KEY, locale);
localStorage.setItem("fly-island-settings", JSON.stringify({ colorScheme: theme, agentShowAntigravity: true }));
localStorage.setItem(NATIVE_PLUGINS_KEY, JSON.stringify(["cursor", "kimiCode", "codebuddy", "hermes", "antigravity", "zcode", "relay"]));
localStorage.setItem(DISABLED_NATIVE_PLUGINS_KEY, JSON.stringify(["codebuddy"]));
localStorage.removeItem("fly-island-agent-approval");
localStorage.removeItem("fly-island-agent-sounds");
localStorage.removeItem("fly-island-settings-focus");
localStorage.removeItem("fly-island-settings-legacy-ui");

const manifests = [minimax, doubao].map((raw) => ({
  ...raw, settings: raw.settings.map((setting) => ({ options: [], ...setting })),
})) as unknown as PluginManifest[];
const installed = Object.fromEntries(manifests.map((manifest): [string, InstalledPlugin] => [
  manifest.id, { manifest, enabled: true, directory: "D:\\qa-plugins", development: false, settings: {} },
]));
const now = Date.now();
const live: PluginsSnapshot["live"] = {
  minimax: { status: "running", quota: [{ id: "plan", label: "MiniMax Token Plan", remainingPercent: 68, secondaryPercent: 91, balance: null, resetsAt: null, updatedAt: now }],
    sessions: [], notifications: [] },
  "doubao-sessions": { status: "running", quota: [], sessions: [], notifications: [] },
};
let hooks: AgentHooksState = { claudeCode: "outdated", codex: "current", scriptsOutdated: true };
let status: AgentStatusSnapshot = { claudeCode: { phase: "idle", updatedAt: now }, codex: { phase: "running", updatedAt: now },
  others: [], updatedAt: now, statusPath: "D:\\qa\\agent-status.json" };
const hookCalls: string[] = [];
pluginMock.handle = (command, args) => {
  const id = String(args.id);
  if (command === "get_plugins") return structuredClone({ registry: { installed, developerMode: false, indexUrl: "" }, live });
  if (command === "get_agent_status") return status;
  if (command === "get_agent_hooks_state") return hooks;
  if (command === "install_agent_status_hooks") {
    hookCalls.push(command);
    hooks = { claudeCode: "current", codex: "current", scriptsOutdated: false };
    return { scriptsDir: "D:\\qa\\hooks", statusPath: "", codexConfigPath: "", claudeConfigPath: "", installedAt: now };
  }
  if (command === "clear_agent_status") {
    hookCalls.push(String(args.provider));
    status = { ...status, claudeCode: { phase: "idle", updatedAt: now } };
    return status;
  }
  if (command === "set_plugin_enabled") {
    installed[id].enabled = Boolean(args.enabled);
    return emit(PLUGINS_EVENT);
  }
  if (command === "set_plugin_setting") {
    installed[id].settings[String(args.key)] = args.value as boolean | string;
    return emit(PLUGINS_EVENT);
  }
  if (command === "run_plugin_action") return null;
  return undefined;
};

const messages: string[] = [];
const check = (condition: unknown, message: string) => {
  if (!condition) throw new Error(message);
  messages.push(`PASS ${message}`);
};
const element = <T extends HTMLElement = HTMLElement>(selector: string) => {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Missing ${selector}`);
  return found;
};
const waitFor = async (probe: () => unknown, label: string) => {
  const start = performance.now();
  while (performance.now() - start < 10_000) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 60)); });
    if (probe()) return;
  }
  throw new Error(`Timed out waiting for ${label}`);
};
const click = async (target: HTMLElement) => { await act(async () => target.click()); };
const page = (category: string) => click(element(`.settings-sidebar__item[data-category="${category}"]`));
const card = (key: string) => element(`[data-settings-anchor="${key}"]`);
const disclosure = (key: string) => card(key).querySelector<HTMLButtonElement>(".agent-tool-card__disclosure")!;
const source = (key: string) => card(key).querySelector<HTMLInputElement>(".agent-tool-card__switch input")!;
const expanded = (key: string) => card(key).dataset.agentToolExpanded === "true";
const cards = () => [...document.querySelectorAll<HTMLElement>(".agent-tool-card")];
const sectionTitles = (key: string) => [...card(key).querySelectorAll(".agent-tool-card__section-title")].map((node) => node.textContent);
const quota = (key: string) => card(key).querySelector<HTMLInputElement>("[data-settings-row='quota'] input")!;
const rowFound = (key: string, row: string) => card(key).querySelector(`[data-settings-row="${row}"] .settings-row--found`);
const querySettings = async (value: string) => {
  const input = element<HTMLInputElement>(".settings-search-field__input");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await waitFor(() => document.querySelector(".settings-search__item"), `results for ${value}`);
};
const result = (title: string, tool: string) => [...document.querySelectorAll<HTMLButtonElement>(".settings-search__item")].find((row) =>
  row.querySelector(".settings-search__item-title")?.textContent === title && row.querySelector(".settings-search__item-meta")?.textContent?.includes(tool));
const root = createRoot(element("#root"));
const mount = () => root.render(<StrictMode><I18nProvider><SettingsWindow /></I18nProvider></StrictMode>);

function QuotaProbe({ settings }: { settings: IslandSettings }) {
  const { agentUsages } = useIslandAgents(settings);
  return <AgentQuotaRings usages={agentUsages} />;
}

if (!automated) {
  mount();
  const show = () => {
    const sidebar = document.querySelector<HTMLButtonElement>('[data-category="agents"]');
    if (!sidebar) { setTimeout(show, 50); return; }
    sidebar.click();
  };
  show();
} else try {
  await act(async () => mount());
  await page("agents");
  await waitFor(() => cards().length === 13 && document.querySelector(".agent-tool-card__badge--running"), "installed cards and status");
  const keys = cards().map((node) => node.dataset.settingsAnchor);
  check(keys.slice(0, 4).join() === "builtin:claudeCode,builtin:codex,builtin:dsh,builtin:workbuddy", "Four built-ins are always first in the specified order");
  check(cards().slice(4).map((node) => node.querySelector(".agent-tool-card__name")!.textContent).join() ===
    cards().slice(4).map((node) => node.querySelector(".agent-tool-card__name")!.textContent!).sort((a, b) => a.localeCompare(b, locale, { sensitivity: "base", numeric: true })).join(), "Installed plugin cards sort by displayed name");
  check(cards().every((node) => node.dataset.agentToolExpanded === "false") && !document.querySelector(".agent-tool-card__body"), "Healthy or disconnected tools start collapsed");
  check(document.querySelectorAll('[data-category="agents"]').length === 1 && !document.querySelector('[data-category="agentConnect"]'), "Only AI Tools remains in the sidebar");
  check(document.querySelector(".editor-panel > .settings-group")?.getAttribute("data-settings-anchor") === "ai:display"
    && document.querySelector("[data-settings-anchor='ai:display']")?.nextElementSibling?.getAttribute("data-settings-anchor") === "ai:alerts"
    && document.querySelectorAll("[data-settings-anchor='ai:display'] .settings-row").length === 5
    && document.querySelectorAll("[data-settings-anchor='ai:alerts'] .settings-row").length === 5, "Display and Alerts and approvals are exactly the two global groups");
  check(document.documentElement.dataset.theme === theme, `Uses the real ${theme} theme`);
  const header = card("builtin:claudeCode").querySelector<HTMLElement>(".agent-tool-card__header")!;
  check(header.offsetHeight === 56 && getComputedStyle(header).paddingLeft === "16px" && getComputedStyle(header).paddingRight === "16px"
    && getComputedStyle(header.querySelector(".agent-tool-card__name")!).fontSize === getComputedStyle(element("[data-settings-anchor='ai:display'] .settings-row__title")).fontSize,
  "Tool headers use the approved dimensions and existing row title size");
  const cardStyle = getComputedStyle(card("builtin:claudeCode").querySelector(".settings-group__card")!);
  const originalStyle = getComputedStyle(element("[data-settings-anchor='ai:display'] .settings-group__card"));
  check(cardStyle.backgroundColor === originalStyle.backgroundColor && cardStyle.borderColor === originalStyle.borderColor
    && cardStyle.borderRadius === originalStyle.borderRadius, "Cards use the exact existing group tokens");
  check(!source("native:codebuddy").checked && source("native:codebuddy").disabled, "Installed but market-disabled native plugins stay muted");

  await click(disclosure("builtin:claudeCode"));
  check(expanded("builtin:claudeCode") && sectionTitles("builtin:claudeCode").join() === [text.agent.tools.connection, text.agent.tools.quota].join(),
    "Claude expands Connection and Quota only; no new fine-grained session controls");
  await click(card("builtin:claudeCode").querySelector<HTMLButtonElement>("[data-settings-row='hooks'] button")!);
  await waitFor(() => hookCalls.length === 1 && card("builtin:claudeCode").textContent?.includes("D:\\qa\\hooks"), "hook install result");
  check(commands.includes("install_agent_status_hooks"), "Connection invokes the original shared native hook installation");
  await click(disclosure("builtin:claudeCode"));
  check(!expanded("builtin:claudeCode"), "The header collapses an open card");
  status = { ...status, claudeCode: { phase: "stale", updatedAt: Date.now() } };
  await waitFor(() => expanded("builtin:claudeCode"), "interrupted card auto-expansion");
  check(card("builtin:claudeCode").querySelector(".agent-tool-card__badge--interrupted"), "An interrupted tool auto-expands");
  await click(card("builtin:claudeCode").querySelector<HTMLButtonElement>("[data-settings-row='status'] button")!);
  check(hookCalls.includes("claudeCode"), "Clearing an interrupted status keeps the original provider command");
  await click(source("builtin:claudeCode"));
  await click(disclosure("builtin:claudeCode"));
  check(!expanded("builtin:claudeCode") && disclosure("builtin:claudeCode").disabled && !card("builtin:claudeCode").querySelector(".agent-tool-card__badge")
    && !loadSettings().agentShowClaudeCode, "An off source closes, hides its badge and cannot expand");

  await click(disclosure("package:minimax"));
  check(sectionTitles("package:minimax").join() === [text.agent.tools.connection, text.agent.tools.quota, text.agent.tools.reminders].join()
    && card("package:minimax").querySelector(".agent-tool-card__body")?.lastElementChild?.classList.contains("agent-tool-card__permissions"),
  "MiniMax has Connection, Quota, Alerts, then permissions after all sections");
  check(quota("package:minimax").checked && loadSettings().agentShowMinimaxQuota, "Old configurations enable MiniMax quota by default");
  const oldRings = loadSettings().agentQuotaSources.join();
  const probeRoot = createRoot(element("#quota-probe"));
  const renderQuota = () => probeRoot.render(<I18nProvider><QuotaProbe settings={loadSettings()} /></I18nProvider>);
  const ring = () => document.querySelector("#quota-probe .agent-quota__agent--plugin[aria-label^='MiniMax Token Plan']");
  await act(async () => renderQuota());
  await waitFor(ring, "MiniMax ring on Agent page");
  await click(quota("package:minimax"));
  await act(async () => renderQuota());
  check(!ring() && !loadSettings().agentShowMinimaxQuota && loadSettings().agentQuotaSources.join() === oldRings, "MiniMax off removes only its real Agent quota ring, preserving the old selection");
  await click(quota("package:minimax"));
  await act(async () => renderQuota());
  await waitFor(ring, "restored MiniMax ring");
  check(ring() && loadSettings().agentShowMinimaxQuota, "Re-enabling MiniMax restores its actual quota renderer");
  await act(async () => probeRoot.unmount());
  await click(disclosure("package:minimax"));

  await querySettings(text.agent.tools.quota);
  check(element(".settings-search__item-title").textContent === text.agent.tools.quotaToggle, "A matching quota switch ranks above descriptive permission or field aliases");
  check(result(text.agent.tools.quotaToggle, text.plugins.market.items.minimax.name), "Search indexes folded, installed MiniMax quota");
  await click(result(text.agent.tools.quotaToggle, text.plugins.market.items.minimax.name)!);
  await waitFor(() => rowFound("package:minimax", "quota"), "MiniMax quota highlight");
  check(expanded("package:minimax") && !expanded("builtin:dsh") && rowFound("package:minimax", "quota"), "Search opens the correct identical-label row and highlights it");
  await querySettings(text.agent.tools.quota);
  await click(result(text.agent.tools.quotaToggle, text.agent.sources.claudeCode)!);
  await waitFor(() => card("builtin:claudeCode").querySelector(".agent-tool-card__header.settings-row--found"), "off source header highlight");
  check(!expanded("builtin:claudeCode") && !source("builtin:claudeCode").checked, "Search does not silently switch on a tool");
  await click(source("builtin:claudeCode"));
  await waitFor(() => rowFound("builtin:claudeCode", "quota"), "pending quota row after explicit enable");
  check(expanded("builtin:claudeCode"), "Explicitly enabling reveals the pending search destination");

  await querySettings(text.agent.zcodeApiKey.platformOptions.zai);
  await click(result(text.agent.zcodeApiKey.title, text.plugins.market.items.zcode.name)!);
  await waitFor(() => rowFound("native:zcode", "api-key"), "conditional dialog label highlight");
  check(expanded("native:zcode") && !document.querySelector(".settings-dialog"), "Searching a dialog option locates its existing entry without invoking it");

  await page("general");
  await act(async () => setMockWorkbuddy({ status: "loginRequired" }));
  await page("agents");
  await waitFor(() => expanded("builtin:workbuddy"), "expired WorkBuddy default");
  check(card("builtin:workbuddy").querySelector(".agent-tool-card__badge--expired") && cards().filter((node) => node.dataset.agentToolExpanded === "true").length === 1,
    "Expired WorkBuddy alone expands by default");
  const login = card("builtin:workbuddy").querySelector<HTMLButtonElement>("[data-settings-row='login'] button")!;
  check(login.textContent === text.agent.workbuddy.signIn, "Expired login offers the original sign-in action");
  await click(login);
  check(commands.includes("open_workbuddy_login"), "WorkBuddy opens the original native login flow");
  await click(disclosure("builtin:workbuddy"));
  await act(async () => setMockWorkbuddy({ status: "loginRequired" }));
  check(!expanded("builtin:workbuddy"), "A repeated attention state does not override a manual collapse");

  await page("general");
  await act(async () => {
    localStorage.setItem("fly-island-settings-focus", JSON.stringify({ section: "agentConnect", requestedAt: Date.now() }));
    window.dispatchEvent(new StorageEvent("storage", { key: "fly-island-settings-focus", newValue: "x", storageArea: localStorage }));
  });
  await waitFor(() => rowFound("builtin:claudeCode", "hooks"), "legacy connection deep link");
  check(expanded("builtin:claudeCode") && element(".settings-page__title").textContent === text.categories.agents, "Legacy connection route jumps directly to the unified hook row");
  check(element(".editor-panel").scrollWidth <= element(".editor-panel").clientWidth + 1, "No horizontal overflow in the settings viewport");
  await click(element(".agent-tool-list__market button"));
  check(element(".settings-page__title").textContent === text.categories.plugins, "The bottom link opens the plugin market");

  await act(async () => root.unmount());
  document.documentElement.dataset.testResult = "passed";
} catch (error) {
  document.documentElement.dataset.testResult = "failed";
  messages.push(`FAIL ${String(error)}`);
  console.error(error);
} finally {
  element("#results").textContent = messages.join("\n");
  if (automated) restore();
}
