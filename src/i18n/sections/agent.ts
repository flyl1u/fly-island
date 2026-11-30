export type AgentText = {
  dshHosts: { official: string; desktop: string; dataelement: string; anywhere: string };
  running: (provider: string) => string;
  failed: (provider: string) => string;
  stale: (provider: string) => string;
  idleOrDone: string;
  phase: {
    running: string;
    completed: string;
    failed: string;
    stale: string;
    waiting: string;
    idle: string;
  };
  sessions: {
    title: string;
    open: string;
    empty: string;
    emptyHint: string;
    focus: (title: string) => string;
    notFound: string;
    notFoundEnded: string;
    justNow: string;
    yourPrompt: (prompt: string) => string;
    minutesAgo: (minutes: number) => string;
    activeCount: (count: number) => string;
    duration: (parts: { hours: number; minutes: number; seconds: number }) => string;
    elapsedRunning: (duration: string) => string;
    elapsedDone: (duration: string) => string;
    /** Badges for the modes in which a session acts without asking; the default mode has none. */
    permissionModes: Record<"auto" | "bypass" | "acceptEdits" | "plan", string>;
    subagents: (count: number) => string;
    /** The agent's own task list (roadmap B6.5.4): steps done of all, and the step running. */
    todos: (done: number, total: number) => string;
    todosCurrent: (step: string) => string;
    backgroundTasks: (count: number) => string;
    /** The context size a card shows at its right end (formatTokens). */
    contextTokens: (size: string) => string;
    remove: (title: string) => string;
    remoteOnly: (host: string) => string;
    /** The Agent page's heading over this computer's sessions, when others are listed too. */
    thisComputer: string;
    /** Heading of sessions without a known folder, when grouped by project. */
    noProject: string;
    removed: string;
    undo: string;
    /** A finished session whose reply ends on the "your turn" marker. */
    yourTurn: string;
    /** A session compacting its context (PreCompact hook); it can take a minute or two. */
    compacting: string;
  };
  /** The usage line at the top of the Agent page. */
  usage: {
    label: string;
    codexLabel: string;
    dshLabel: string;
    dshWallet: (currency: string, total: string, toppedUp: string, granted: string) => string;
    dshWalletTotal: (currency: string, total: string) => string;
    dshWalletParts: (toppedUp: string, granted: string) => string;
    dshAvailable: string;
    dshEmpty: string;
    dshLegend: string[];
    fromDshApi: string;
    fromDshAccount: string;
    /** Why DSH is set up but shows no balance: a word or two beside the empty ring, then the hover detail. */
    dshProblem: Record<"noSession" | "customRoute" | "credential" | "timeout" | "network" | "auth" | "http" | "format", { short: string; detail: string }>;
    workbuddy: { label: string; credits: (value: string) => string; balance: (remaining: string, total: string) => string; percent: (value: number) => string; source: string };
    /** Third-party relay balances: money, not percentage windows. */
    relay: {
      label: (name: string, adapter: string) => string;
      balance: (remaining: string, total: string | null) => string;
      used: (value: string) => string;
      percent: (value: number) => string;
      spend: (kind: string, value: string) => string;
      today: string; week: string; month: string; allTime: string;
      unlimited: string;
      source: string;
      problem: Record<"credential" | "auth" | "network" | "http" | "format" | "unknown", { short: string; detail: string }>;
    };
    fiveHour: string;
    sevenDay: string;
    /** Compact time left: "1d10h", "3h20m", "42m". */
    resetsIn: (parts: { days: number; hours: number; minutes: number }) => string;
    /** Read out after the line when the snapshot is old. */
    stale: string;
    updatedAgo: (minutes: number) => string;
    fromHud: string;
    fromMagpie: string;
    fromCodex: string;
    /** "3 分钟前更新 · 来自 claude-hud", on the line's hover card. */
    updated: (ago: string, source: string) => string;
    /** Claude desktop's usage history as the source of the numbers. */
    fromClaudeDesktop: string;
    fromKimi: string;
    fromZcode: string;
    fromAntigravity: string;
    /** One window on the quota rings' card: "5 小时 剩余 96%（已用 4%）". */
    left: (window: string, left: number, used: number) => string;
    /** Which ring is which, first on the card. */
    ringsLegend: string;
    weekly: string;
    modelQuota: string;
    ringHint: (window: string, left: number) => string;
    ringUnknown: (window: string) => string;
    balanceHint: (balance: string) => string;
    /** The rings' accessible name: the agent's usage, then each window's summary. */
    rings: (label: string, windows: string[]) => string;
  };
  /** The card for a permission request an agent waits on (roadmap B6 phase 2). */
  approval: {
    label: (tool: string) => string;
    more: (count: number) => string;
    expand: string;
    collapse: string;
    deny: string;
    allow: string;
    allowAlways: string;
    /** The tooltip of "always allow", with the rule it adds for this session. */
    allowAlwaysHint: (rule: string) => string;
    terminal: string;
    terminalHint: string;
  };
  /** The card for a question Claude Code asks with AskUserQuestion (roadmap B6 phase 3). */
  question: {
    label: string;
    other: string;
    submit: string;
  };
  /** The collapsed island's line when a usage limit runs low or resets (roadmap B6.5.2). */
  quota: {
    dshEmpty: string;
    dshRestored: string;
    workbuddyEmpty: string;
    workbuddyRestored: string;
    low: (agent: string, window: string, used: number) => string;
    reset: (agent: string, window: string) => string;
    fiveHour: string;
    sevenDay: string;
  };
  /** The body of a phone push (roadmap B6.5.5); the title is the session's name. */
  push: Record<"waiting" | "completed" | "failed", (agent: string) => string>;
};

export const zhCN: AgentText = {
  dshHosts: { official: "DSH", desktop: "DSH Desktop", dataelement: "DSH Desktop (dataelement)", anywhere: "DSH Desktop (anywhere)" },
  running: (provider) => `${provider} 正在运行`,
  failed: (provider) => `${provider} 运行失败`,
  stale: (provider) => `${provider} 可能已中断`,
  idleOrDone: "AI Agent 空闲或已完成",
  phase: {
    running: "正在运行",
    completed: "已完成",
    failed: "运行失败",
    stale: "可能已中断",
    waiting: "等待确认",
    idle: "空闲",
  },
  sessions: {
    title: "Agent 会话",
    open: "查看 Agent 会话",
    empty: "最近 2 小时没有 Agent 会话",
    emptyHint: "在 Claude Code / Codex / DeepSeek Harness 里开始对话后会显示在这里",
    focus: (title) => `切换到「${title}」所在的窗口`,
    notFound: "没找到对应的窗口",
    notFoundEnded: "没找到对应的窗口，会话可能已经关掉了",
    justNow: "刚刚",
    yourPrompt: (prompt) => `你：${prompt}`,
    minutesAgo: (minutes) => (minutes < 60 ? `${minutes} 分` : `${Math.floor(minutes / 60)} 小时`),
    activeCount: (count) => `${count} 个 Agent 会话正在运行，点击查看`,
    duration: ({ hours, minutes, seconds }) =>
      hours > 0 ? `${hours} 小时 ${minutes} 分` : minutes > 0 ? `${minutes} 分 ${seconds} 秒` : `${seconds} 秒`,
    elapsedRunning: (duration) => `已运行 ${duration}`,
    elapsedDone: (duration) => `用时 ${duration}`,
    permissionModes: { auto: "自动", bypass: "跳过确认", acceptEdits: "自动改文件", plan: "计划" },
    subagents: (count) => `${count} 个子 Agent`,
    todos: (done, total) => `${done}/${total} 步`,
    todosCurrent: (step) => `正在：${step}`,
    backgroundTasks: (count) => `${count} 个后台任务`,
    contextTokens: (size) => `${size} tokens`,
    remove: (title) => `归档「${title}」`,
    remoteOnly: (host) => `没找到连着 ${host} 的终端或编辑器窗口`,
    thisComputer: "本机",
    noProject: "未知项目",
    removed: "已归档",
    undo: "撤销",
    yourTurn: "等你回复",
    compacting: "正在压缩上下文",
  },
  usage: {
    label: "Claude 用量",
    codexLabel: "Codex 用量",
    dshLabel: "DSH 余额",
    dshWallet: (currency, total, toppedUp, granted) => `${currency} 余额 ${total}（充值 ${toppedUp} · 赠送 ${granted}）`,
    dshWalletTotal: (currency, total) => `${currency} 余额 ${total}`,
    dshWalletParts: (toppedUp, granted) => `充值 ${toppedUp} · 赠送 ${granted}`,
    dshAvailable: "余额可用",
    dshEmpty: "余额不足",
    dshLegend: ["内外两圈：余额可用", "实心表示可用，不代表百分比。", "余额不是订阅额度，没有重置窗口。"],
    fromDshApi: "DeepSeek API 余额接口",
    fromDshAccount: "DSH 账户余额接口",
    dshProblem: {
      noSession: { short: "暂无会话", detail: "没有找到 DSH 会话，无法确定当前使用的账户。" },
      customRoute: { short: "自定义接口", detail: "DSH 设置了自定义接口地址，为保护密钥，不向官方查询余额。" },
      credential: { short: "未找到凭据", detail: "没有读到 DSH 保存的 DeepSeek 凭据，请在 DSH 里重新登录或填写 API key。" },
      timeout: { short: "查询超时", detail: "查询余额超时，请检查网络或代理，稍后会自动重试。" },
      network: { short: "无法连接", detail: "连不上 DeepSeek，请检查网络或代理，稍后会自动重试。" },
      auth: { short: "凭据失效", detail: "DeepSeek 拒绝了 DSH 的凭据，请在 DSH 里重新登录或更换 API key。" },
      http: { short: "服务出错", detail: "DeepSeek 余额接口返回错误，稍后会自动重试。" },
      format: { short: "无法识别", detail: "余额接口返回的格式无法识别，可能需要更新 Fly Island。" },
    },
    workbuddy: {
      label: "WorkBuddy 积分",
      credits: (value) => `${value} 积分`,
      balance: (remaining, total) => `剩余 ${remaining} / ${total} 积分`,
      percent: (value) => `剩余 ${value}%`,
      source: "WorkBuddy 官网",
    },
    relay: {
      label: (name, adapter) => `${name} · ${({ "newapi-account": "New API 账户", "newapi-token": "New API 令牌", sub2api: "Sub2API", custom: "自定义" } as Record<string, string>)[adapter] ?? adapter}`,
      balance: (remaining, total) => (total === null ? `剩余 ${remaining}` : `剩余 ${remaining} / 共 ${total}`),
      used: (value) => `已用 ${value}`,
      percent: (value) => `剩余 ${value}%`,
      spend: (kind, value) => `${kind}消费 ${value}`,
      today: "今日", week: "近 7 天", month: "本月", allTime: "累计",
      unlimited: "不限额度",
      source: "来自第三方中转站",
      problem: {
        credential: { short: "未配置", detail: "账号缺少凭据，请在设置里填写 API Key 或令牌。" },
        auth: { short: "凭据失效", detail: "中转站拒绝了凭据，请检查 Key 或令牌是否正确。" },
        network: { short: "无法连接", detail: "连不上中转站，请检查网络或地址，稍后会自动重试。" },
        http: { short: "服务出错", detail: "中转站接口返回错误，稍后会自动重试。" },
        format: { short: "无法识别", detail: "余额格式无法识别，请检查适配器与 JSON 路径设置。" },
        unknown: { short: "查询失败", detail: "余额查询失败，请稍后重试。" },
      },
    },
    fiveHour: "5 小时",
    sevenDay: "7 天",
    resetsIn: ({ days, hours, minutes }) =>
      days > 0 ? `${days} 天 ${hours} 小时后重置` : hours > 0 ? `${hours} 小时 ${minutes} 分后重置` : `${minutes} 分后重置`,
    stale: "可能已过时",
    updatedAgo: (minutes) => (minutes < 1 ? "刚刚更新" : minutes < 60 ? `${minutes} 分钟前更新` : `${Math.floor(minutes / 60)} 小时前更新`),
    fromHud: "来自 claude-hud",
    fromMagpie: "来自 magpie",
    fromCodex: "来自 Codex 会话记录",
    updated: (ago, source) => `${ago} · ${source}`,
    fromClaudeDesktop: "来自 Claude 桌面版",
    fromKimi: "来自 Kimi Code 官网用量",
    fromZcode: "来自 Z Code 官网用量",
    fromAntigravity: "来自 Antigravity 本机额度",
    left: (window, left, used) => `${window} 剩余 ${left}%（已用 ${used}%）`,
    ringsLegend: "外圈 5 小时 · 内圈 7 天 · 显示剩余额度",
    weekly: "每周",
    modelQuota: "模型额度",
    ringHint: (window, left) => `${window} · 剩余 ${left}%`,
    ringUnknown: (window) => `${window} · 暂无数据`,
    balanceHint: (balance) => `余额 · ${balance}`,
    rings: (label, windows) => [label, ...windows].join("；"),
  },
  approval: {
    label: (tool) => `请求使用 ${tool}`,
    more: (count) => `还有 ${count} 个`,
    expand: "展开完整内容",
    collapse: "收起",
    deny: "拒绝",
    allow: "允许",
    allowAlways: "始终允许",
    allowAlwaysHint: (rule) => `本次会话内不再询问：${rule}`,
    terminal: "到终端",
    terminalHint: "交回终端处理，并切换到它的窗口",
  },
  question: {
    label: "在问你",
    other: "其他回答…",
    submit: "提交",
  },
  quota: {
    dshEmpty: "DSH 余额不足",
    dshRestored: "DSH 余额已恢复可用",
    workbuddyEmpty: "WorkBuddy 积分已用完",
    workbuddyRestored: "WorkBuddy 积分已恢复",
    low: (agent, window, used) => `${agent} ${window}额度已用 ${used}%`,
    reset: (agent, window) => `${agent} ${window}额度已刷新`,
    fiveHour: "5 小时",
    sevenDay: "7 天",
  },
  push: {
    waiting: (agent) => `${agent} 在等你确认或回答`,
    completed: (agent) => `${agent} 完成了这一轮`,
    failed: (agent) => `${agent} 出错了`,
  },
};

export const en: AgentText = {
  dshHosts: { official: "DSH", desktop: "DSH Desktop", dataelement: "DSH Desktop (dataelement)", anywhere: "DSH Desktop (anywhere)" },
  running: (provider) => `${provider} is running`,
  failed: (provider) => `${provider} failed`,
  stale: (provider) => `${provider} may have stalled`,
  idleOrDone: "AI Agent idle or finished",
  phase: {
    running: "Running",
    completed: "Done",
    failed: "Failed",
    stale: "Stalled",
    waiting: "Waiting for you",
    idle: "Idle",
  },
  sessions: {
    title: "Agent sessions",
    open: "Show agent sessions",
    empty: "No agent sessions in the last 2 hours",
    emptyHint: "Conversations in Claude Code, Codex or DeepSeek Harness show up here",
    focus: (title) => `Switch to the window running "${title}"`,
    notFound: "No matching window found",
    notFoundEnded: "No matching window; the session may have been closed",
    justNow: "<1m",
    yourPrompt: (prompt) => `You: ${prompt}`,
    minutesAgo: (minutes) => (minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h`),
    activeCount: (count) => (count === 1 ? "1 agent session running; click to view" : `${count} agent sessions running; click to view`),
    duration: ({ hours, minutes, seconds }) =>
      hours > 0 ? `${hours}h ${minutes}m` : minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`,
    elapsedRunning: (duration) => `running ${duration}`,
    elapsedDone: (duration) => `took ${duration}`,
    permissionModes: { auto: "Auto", bypass: "Bypass", acceptEdits: "Accept edits", plan: "Plan" },
    subagents: (count) => (count === 1 ? "1 subagent" : `${count} subagents`),
    todos: (done, total) => `${done}/${total} steps`,
    todosCurrent: (step) => `Now: ${step}`,
    backgroundTasks: (count) => (count === 1 ? "1 background task" : `${count} background tasks`),
    contextTokens: (size) => `${size} tokens`,
    remove: (title) => `Archive "${title}"`,
    remoteOnly: (host) => `No terminal or editor window connected to ${host}`,
    thisComputer: "This computer",
    noProject: "No project",
    removed: "Archived",
    undo: "Undo",
    yourTurn: "Your turn",
    compacting: "Compacting context",
  },
  usage: {
    label: "Claude usage",
    codexLabel: "Codex usage",
    dshLabel: "DSH balance",
    dshWallet: (currency, total, toppedUp, granted) => `${currency} balance ${total} (topped up ${toppedUp} · bonus ${granted})`,
    dshWalletTotal: (currency, total) => `${currency} balance ${total}`,
    dshWalletParts: (toppedUp, granted) => `Topped up ${toppedUp} · Bonus ${granted}`,
    dshAvailable: "Balance available",
    dshEmpty: "Insufficient balance",
    dshLegend: ["Both rings: usable balance", "Filled = available; no percentage.", "Prepaid, no subscription window."],
    fromDshApi: "DeepSeek API balance endpoint",
    fromDshAccount: "DSH account balance endpoint",
    dshProblem: {
      noSession: { short: "No session", detail: "No DSH session was found, so the account in use is unknown." },
      customRoute: { short: "Custom API", detail: "DSH uses a custom endpoint; to protect its key, the official balance is not queried." },
      credential: { short: "No credential", detail: "DSH's saved DeepSeek credential was not found. Sign in again or add an API key in DSH." },
      timeout: { short: "Timed out", detail: "The balance request timed out. Check your network or proxy; it retries shortly." },
      network: { short: "Offline", detail: "Can't reach DeepSeek. Check your network or proxy; it retries shortly." },
      auth: { short: "Expired", detail: "DeepSeek rejected DSH's credential. Sign in again or replace the API key in DSH." },
      http: { short: "Server error", detail: "DeepSeek's balance endpoint returned an error; it retries shortly." },
      format: { short: "Unrecognized", detail: "The balance response was not recognized; Fly Island may need an update." },
    },
    workbuddy: {
      label: "WorkBuddy credits",
      credits: (value) => `${value} credits`,
      balance: (remaining, total) => `${remaining} of ${total} credits left`,
      percent: (value) => `${value}% left`,
      source: "WorkBuddy website",
    },
    relay: {
      label: (name, adapter) => `${name} · ${({ "newapi-account": "New API account", "newapi-token": "New API token", sub2api: "Sub2API", custom: "Custom" } as Record<string, string>)[adapter] ?? adapter}`,
      balance: (remaining, total) => (total === null ? `${remaining} left` : `${remaining} of ${total} left`),
      used: (value) => `${value} used`,
      percent: (value) => `${value}% left`,
      spend: (kind, value) => `${kind} spend ${value}`,
      today: "Today", week: "7 days", month: "This month", allTime: "All time",
      unlimited: "Unlimited",
      source: "from third-party relay",
      problem: {
        credential: { short: "No key", detail: "This account has no credential. Add an API key or token in settings." },
        auth: { short: "Rejected", detail: "The relay rejected the credential. Check the key or token." },
        network: { short: "Offline", detail: "Cannot reach the relay. Check the network or address; it retries shortly." },
        http: { short: "Server error", detail: "The relay endpoint returned an error; it retries shortly." },
        format: { short: "Unrecognized", detail: "The balance format was not recognized. Check the adapter and JSON path." },
        unknown: { short: "Failed", detail: "The balance query failed. Try again shortly." },
      },
    },
    fiveHour: "5h",
    sevenDay: "7d",
    resetsIn: ({ days, hours, minutes }) => (days > 0 ? `resets in ${days}d${hours}h` : hours > 0 ? `resets in ${hours}h${minutes}m` : `resets in ${minutes}m`),
    stale: "may be stale",
    updatedAgo: (minutes) => (minutes < 1 ? "updated just now" : minutes < 60 ? `updated ${minutes} min ago` : `updated ${Math.floor(minutes / 60)} h ago`),
    fromHud: "via claude-hud",
    fromMagpie: "from magpie",
    fromCodex: "from Codex's session logs",
    updated: (ago, source) => `${ago} · ${source}`,
    fromClaudeDesktop: "from the Claude desktop app",
    fromKimi: "from Kimi Code's usage service",
    fromZcode: "from Z Code's usage service",
    fromAntigravity: "from Antigravity's quota on this computer",
    left: (window, left, used) => `${window} ${left}% left (${used}% used)`,
    ringsLegend: "Outer ring 5h · inner ring 7d · showing what is left",
    weekly: "Weekly",
    modelQuota: "Model quota",
    ringHint: (window, left) => `${window} · ${left}% left`,
    ringUnknown: (window) => `${window} · Unavailable`,
    balanceHint: (balance) => `Balance · ${balance}`,
    rings: (label, windows) => [label, ...windows].join("; "),
  },
  approval: {
    label: (tool) => `Wants to use ${tool}`,
    more: (count) => `${count} more`,
    expand: "Show all of it",
    collapse: "Show less",
    deny: "Deny",
    allow: "Allow",
    allowAlways: "Always",
    allowAlwaysHint: (rule) => `Don't ask again this session: ${rule}`,
    terminal: "Terminal",
    terminalHint: "Hand it back to the terminal and switch to its window",
  },
  question: {
    label: "Asks you",
    other: "Something else…",
    submit: "Submit",
  },
  quota: {
    dshEmpty: "DSH balance exhausted",
    dshRestored: "DSH balance available again",
    workbuddyEmpty: "WorkBuddy credits used up",
    workbuddyRestored: "WorkBuddy credits available again",
    low: (agent, window, used) => `${agent} ${window} usage at ${used}%`,
    reset: (agent, window) => `${agent} ${window} usage reset`,
    fiveHour: "5-hour",
    sevenDay: "7-day",
  },
  push: {
    waiting: (agent) => `${agent} is waiting for your approval or answer`,
    completed: (agent) => `${agent} finished its turn`,
    failed: (agent) => `${agent} failed`,
  },
};

export const es: AgentText = {
  dshHosts: { official: "DSH", desktop: "DSH Desktop", dataelement: "DSH Desktop (dataelement)", anywhere: "DSH Desktop (anywhere)" },
  running: (provider) => `${provider} está trabajando`,
  failed: (provider) => `${provider} falló`,
  stale: (provider) => `${provider} puede haberse trabado`,
  idleOrDone: "Agente de IA inactivo o terminado",
  phase: {
    running: "Trabajando",
    completed: "Listo",
    failed: "Falló",
    stale: "Trabado",
    waiting: "Esperándote",
    idle: "Inactivo",
  },
  sessions: {
    title: "Sesiones de agentes",
    open: "Mostrar sesiones de agentes",
    empty: "No hubo sesiones de agentes en las últimas 2 horas",
    emptyHint: "Las conversaciones en Claude Code, Codex o DeepSeek Harness aparecen aquí",
    focus: (title) => `Cambiar a la ventana donde corre "${title}"`,
    notFound: "No se encontró una ventana que coincida",
    notFoundEnded: "No hay una ventana que coincida; puede que la sesión se haya cerrado",
    justNow: "<1m",
    yourPrompt: (prompt) => `Vos: ${prompt}`,
    minutesAgo: (minutes) => (minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h`),
    activeCount: (count) => (count === 1 ? "1 sesión de agente activa; hacé clic para verla" : `${count} sesiones de agentes activas; hacé clic para verlas`),
    duration: ({ hours, minutes, seconds }) =>
      hours > 0 ? `${hours}h ${minutes}m` : minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`,
    elapsedRunning: (duration) => `trabajando hace ${duration}`,
    elapsedDone: (duration) => `tardó ${duration}`,
    permissionModes: { auto: "Automático", bypass: "Sin permisos", acceptEdits: "Aceptar cambios", plan: "Plan" },
    subagents: (count) => (count === 1 ? "1 subagente" : `${count} subagentes`),
    todos: (done, total) => `${done}/${total} pasos`,
    todosCurrent: (step) => `Ahora: ${step}`,
    backgroundTasks: (count) => (count === 1 ? "1 tarea en segundo plano" : `${count} tareas en segundo plano`),
    contextTokens: (size) => `${size} tokens`,
    remove: (title) => `Archivar "${title}"`,
    remoteOnly: (host) => `No hay una ventana de terminal o editor conectada a ${host}`,
    thisComputer: "Esta computadora",
    noProject: "Sin proyecto",
    removed: "Archivada",
    undo: "Deshacer",
    yourTurn: "Te toca",
    compacting: "Compactando el contexto",
  },
  usage: {
    label: "Uso de Claude",
    codexLabel: "Uso de Codex",
    dshLabel: "Saldo de DSH",
    dshWallet: (currency, total, toppedUp, granted) => `Saldo en ${currency} ${total} (recargado ${toppedUp} · bono ${granted})`,
    dshWalletTotal: (currency, total) => `Saldo en ${currency} ${total}`,
    dshWalletParts: (toppedUp, granted) => `Recargado ${toppedUp} · Bono ${granted}`,
    dshAvailable: "Saldo disponible",
    dshEmpty: "Saldo insuficiente",
    dshLegend: ["Ambos anillos: saldo disponible", "Lleno = disponible; sin porcentaje.", "Prepago, sin periodo de suscripción."],
    fromDshApi: "Consulta de saldo de la API de DeepSeek",
    fromDshAccount: "Consulta de saldo de la cuenta DSH",
    dshProblem: {
      noSession: { short: "Sin sesión", detail: "No se encontró ninguna sesión de DSH, así que no se sabe qué cuenta se está usando." },
      customRoute: { short: "API propia", detail: "DSH usa un punto de conexión propio; para proteger su llave, no se consulta el saldo oficial." },
      credential: { short: "Sin credencial", detail: "No se encontró la credencial de DeepSeek guardada en DSH. Volvé a iniciar sesión o agregá una API Key en DSH." },
      timeout: { short: "Tiempo agotado", detail: "La consulta del saldo tardó demasiado. Revisá tu red o proxy; se reintenta en un momento." },
      network: { short: "Sin conexión", detail: "No se puede llegar a DeepSeek. Revisá tu red o proxy; se reintenta en un momento." },
      auth: { short: "Vencida", detail: "DeepSeek rechazó la credencial de DSH. Volvé a iniciar sesión o cambiá la API Key en DSH." },
      http: { short: "Error del servidor", detail: "La consulta de saldo de DeepSeek devolvió un error; se reintenta en un momento." },
      format: { short: "No reconocido", detail: "No se reconoció la respuesta del saldo; puede que Fly Island necesite una actualización." },
    },
    workbuddy: {
      label: "Créditos de WorkBuddy",
      credits: (value) => `${value} créditos`,
      balance: (remaining, total) => `Quedan ${remaining} de ${total} créditos`,
      percent: (value) => `Queda ${value}%`,
      source: "Sitio web de WorkBuddy",
    },
    relay: {
      label: (name, adapter) => `${name} · ${({ "newapi-account": "Cuenta de New API", "newapi-token": "Token de New API", sub2api: "Sub2API", custom: "Personalizado" } as Record<string, string>)[adapter] ?? adapter}`,
      balance: (remaining, total) => (total === null ? `Quedan ${remaining}` : `Quedan ${remaining} de ${total}`),
      used: (value) => `${value} usado`,
      percent: (value) => `Queda ${value}%`,
      spend: (kind, value) => `Gasto ${kind} ${value}`,
      today: "Hoy", week: "7 días", month: "Este mes", allTime: "Todo",
      unlimited: "Ilimitado",
      source: "de un relay externo",
      problem: {
        credential: { short: "Sin llave", detail: "Esta cuenta no tiene credencial. Agregá una API Key o un token en los ajustes." },
        auth: { short: "Rechazada", detail: "El relay rechazó la credencial. Revisá la llave o el token." },
        network: { short: "Sin conexión", detail: "No se puede llegar al relay. Revisá la red o la dirección; se reintenta en un momento." },
        http: { short: "Error del servidor", detail: "El punto de conexión del relay devolvió un error; se reintenta en un momento." },
        format: { short: "No reconocido", detail: "No se reconoció el formato del saldo. Revisá el adaptador y la ruta JSON." },
        unknown: { short: "Falló", detail: "Falló la consulta del saldo. Intentá de nuevo en un momento." },
      },
    },
    fiveHour: "5h",
    sevenDay: "7d",
    resetsIn: ({ days, hours, minutes }) => (days > 0 ? `se reinicia en ${days}d${hours}h` : hours > 0 ? `se reinicia en ${hours}h${minutes}m` : `se reinicia en ${minutes}m`),
    stale: "puede estar desactualizado",
    updatedAgo: (minutes) => (minutes < 1 ? "actualizado hace un momento" : minutes < 60 ? `actualizado hace ${minutes} min` : `actualizado hace ${Math.floor(minutes / 60)} h`),
    fromHud: "vía claude-hud",
    fromMagpie: "de magpie",
    fromCodex: "de los registros de sesión de Codex",
    updated: (ago, source) => `${ago} · ${source}`,
    fromClaudeDesktop: "de la app de escritorio de Claude",
    fromKimi: "del servicio de uso de Kimi Code",
    fromZcode: "del servicio de uso de Z Code",
    fromAntigravity: "de la cuota de Antigravity en esta computadora",
    left: (window, left, used) => `${window}: queda ${left}% (${used}% usado)`,
    ringsLegend: "Anillo externo 5h · anillo interno 7d · muestra lo que queda",
    weekly: "Semanal",
    modelQuota: "Cuota del modelo",
    ringHint: (window, left) => `${window} · queda ${left}%`,
    ringUnknown: (window) => `${window} · No disponible`,
    balanceHint: (balance) => `Saldo · ${balance}`,
    rings: (label, windows) => [label, ...windows].join("; "),
  },
  approval: {
    label: (tool) => `Quiere usar ${tool}`,
    more: (count) => `${count} más`,
    expand: "Mostrar todo",
    collapse: "Mostrar menos",
    deny: "Rechazar",
    allow: "Permitir",
    allowAlways: "Siempre",
    allowAlwaysHint: (rule) => `No volver a preguntar en esta sesión: ${rule}`,
    terminal: "Terminal",
    terminalHint: "Devolverlo a la terminal y cambiar a su ventana",
  },
  question: {
    label: "Te pregunta",
    other: "Otra cosa…",
    submit: "Enviar",
  },
  quota: {
    dshEmpty: "Se agotó el saldo de DSH",
    dshRestored: "El saldo de DSH vuelve a estar disponible",
    workbuddyEmpty: "Se acabaron los créditos de WorkBuddy",
    workbuddyRestored: "Los créditos de WorkBuddy vuelven a estar disponibles",
    low: (agent, window, used) => `Uso de ${agent} en ${window} al ${used}%`,
    reset: (agent, window) => `Se reinició el uso de ${agent} en ${window}`,
    fiveHour: "5 horas",
    sevenDay: "7 días",
  },
  push: {
    waiting: (agent) => `${agent} espera tu aprobación o respuesta`,
    completed: (agent) => `${agent} terminó su turno`,
    failed: (agent) => `${agent} falló`,
  },
};
