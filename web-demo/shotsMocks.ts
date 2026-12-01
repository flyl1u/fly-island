// Extra native answers for the README screenshots (shots.tsx): the plugins it installs (laptop
// battery, every quota ring), a waiting approval and the plugin market, which the website demo
// leaves out. Anything else goes to the website demo's own mock (mocks.ts), installed first.
type Invoke = (command: string, args?: Record<string, unknown>, options?: unknown) => Promise<unknown>;

export function installShotMocks(language: "zh" | "en", approval: boolean, calm: boolean) {
  const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke } }).__TAURI_INTERNALS__;
  const demo = internals.invoke.bind(internals);
  const now = Date.now();
  const usage = (fiveHour: number, sevenDay: number, source: string) => ({
    updatedAt: now, plan: null, models: [], source,
    fiveHour: { name: "", used: fiveHour, resetsAt: now + 2 * 3_600_000 },
    sevenDay: { name: "", used: sevenDay, resetsAt: now + 3 * 86_400_000 },
  });
  const answers: Record<string, (args: Record<string, unknown>) => unknown> = {
    get_notebook_battery: (args) => ({
      percent: 76, pluggedIn: false, charging: false, secondsRemaining: 3 * 3600 + 25 * 60,
      details: args.includeDetails ? { remainingMwh: 38_300, fullMwh: 50_400, designMwh: 56_000, rateMw: -11_200 } : null,
    }),
    get_antigravity_usage: () => usage(30, 44, "antigravity"),
    get_kimi_usage: () => usage(18, 42, "kimi"),
    get_zcode_usage: () => usage(55, 36, "zcode"),
    get_relay_usage: () => ({ updatedAt: now, accounts: [{
      id: "r1", name: "New API", adapter: "newapi-account", currency: "USD", remaining: 18.6, used: 31.4, total: 50, unlimited: false,
      todaySpend: 1.2, weekSpend: 6.8, monthSpend: 21.5, allTimeSpend: 31.4, problem: null,
    }] }),
    get_dsh_usage: () => ({ updatedAt: now, available: true, source: "dshApi", wallets: [{ currency: "CNY", total: "42.80", granted: "0", toppedUp: "42.80" }] }),
    get_workbuddy_usage: () => ({ status: "connected", usage: { remaining: 640, total: 1000, updatedAt: now } }),
    get_plugins: () => ({ registry: { installed: {}, developerMode: false, indexUrl: "" }, live: {} }),
    get_plugins_index: () => [],
    get_plugin_installs: () => [],
    agent_approval_pending: () => (approval ? [{
      id: 1, kind: "permission", agent: "claudeCode", sessionId: "s0", cwd: "D:\\Projects\\fly-island-website", toolName: "Bash",
      toolInput: { command: "pnpm build && pnpm preview --port 4173", description: language === "en" ? "Build the site and preview it locally" : "构建官网并在本地预览" },
      permissionSuggestions: [{ type: "addRules", rules: [{ toolName: "Bash", ruleContent: "pnpm build:*" }], behavior: "allow", destination: "localSettings" }],
      receivedAt: now,
    }] : []),
  };
  // A waiting session pops the island open after a moment; the collapsed shot keeps it shut.
  if (calm) answers.list_agent_sessions = async (args) => ((await demo("list_agent_sessions", args)) as { phase: string }[])
    .map((session) => (session.phase === "waiting" ? { ...session, phase: "completed" } : session));
  internals.invoke = (command, args = {}, options) => {
    const answer = answers[command];
    return answer ? Promise.resolve(answer(args)) : demo(command, args, options);
  };
}
