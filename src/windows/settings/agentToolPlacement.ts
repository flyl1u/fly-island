import type { AgentProvider, ExternalAgentStatus, HookAgentProvider } from "../../features/agent-status/api";
import type { PlacedPlugin } from "../../features/plugins/placement";
import type { PluginSetting } from "../../features/plugins/api";
import type { IslandSettings } from "../../features/appearance/types";

export const BUILTIN_TOOLS = [
  { id: "claudeCode", setting: "agentShowClaudeCode" },
  { id: "codex", setting: "agentShowCodex" },
  { id: "dsh", setting: "agentShowDsh" },
  { id: "workbuddy", setting: "agentShowWorkbuddy" },
] as const satisfies readonly { id: AgentProvider; setting: keyof IslandSettings }[];

export function builtinToolAnchor(id: (typeof BUILTIN_TOOLS)[number]["id"]) { return `builtin:${id}`; }

/** Native and packaged versions of the same tool may both be installed in development. */
export function pluginToolAnchor(plugin: PlacedPlugin) {
  return `${plugin.native ? "native" : "package"}:${plugin.id}`;
}

/** Manifest v1 has no section metadata. Keep the host's adaptation separate from the package. */
export function pluginSettingSection(id: string, key: string): "connection" | "sessions" | "reminders" | "source" {
  if (id === "minimax" && key === "language") return "reminders";
  if (id === "doubao-sessions") {
    if (key === "enabled") return "source";
    if (key === "notify") return "reminders";
    if (key === "interval" || key === "keep") return "sessions";
  }
  if (id === "hermes" && key === "interval") return "sessions";
  return "connection";
}

export function sourceManifestSetting(id: string, settings: readonly PluginSetting[]) {
  return settings.find((setting) => setting.type === "toggle" && pluginSettingSection(id, setting.key) === "source");
}

export function hookRepairTarget(settings: IslandSettings, hooks?: { claudeCode: string; codex: string } | null): HookAgentProvider {
  if (settings.agentShowClaudeCode && hooks?.claudeCode !== "current") return "claudeCode";
  if (settings.agentShowCodex && hooks?.codex !== "current") return "codex";
  return settings.agentShowClaudeCode || !settings.agentShowCodex ? "claudeCode" : "codex";
}

/** Unknown external reports are diagnostics, never invented installed plugins. */
export function reportedToolAnchor(report: ExternalAgentStatus, plugins: readonly PlacedPlugin[]): string | null {
  const owner = report.id.split("/")[0];
  const plugin = plugins.find((item) => item.category === "agents" && item.external && item.id === owner);
  if (plugin) return pluginToolAnchor(plugin);
  const builtin = BUILTIN_TOOLS.find((item) => item.id === report.agent);
  if (builtin) return builtinToolAnchor(builtin.id);
  const native = plugins.find((item) => item.category === "agents" && item.native && item.native === report.agent);
  return native ? pluginToolAnchor(native) : null;
}
