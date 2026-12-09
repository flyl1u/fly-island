/** Host-owned labels for the AI tools page. Manifest labels remain in the existing plugin contract. */
export type AiToolsText = {
  display: string;
  alertsApproval: string;
  title: string;
  connection: string;
  sessions: string;
  quota: string;
  reminders: string;
  quotaToggle: string;
  hooks: string;
  hooksHint: string;
  hookState: Record<"current" | "outdated" | "notInstalled", string>;
  hookUnknown: string;
  statuses: Record<"running" | "interrupted" | "disconnected" | "expired", string>;
  marketplace: string;
  pluginDisabled: string;
  legacySessions: string;
  legacyConnect: string;
};

export const aiTools = {
  "zh-CN": {
    display: "显示", alertsApproval: "提醒与审批", title: "工具",
    connection: "连接", sessions: "会话", quota: "额度", reminders: "提醒",
    quotaToggle: "在 Agent 页显示额度环",
    hooks: "状态灯钩子", hooksHint: "同时安装或修复 Claude Code 和 Codex 的状态灯钩子。",
    hookState: { current: "钩子已安装", outdated: "钩子需更新", notInstalled: "未安装钩子" },
    hookUnknown: "正在读取钩子状态…",
    statuses: { running: "正在运行", interrupted: "可能已中断", disconnected: "未连接", expired: "登录已过期" },
    marketplace: "在插件市场获取更多 AI 工具",
    pluginDisabled: "请先在插件市场启用此插件。",
    legacySessions: "AI 会话", legacyConnect: "接入 AI 工具",
  },
  en: {
    display: "Display", alertsApproval: "Alerts and approvals", title: "Tools",
    connection: "Connection", sessions: "Sessions", quota: "Quota", reminders: "Alerts",
    quotaToggle: "Show quota rings on the Agent page",
    hooks: "Status light hooks", hooksHint: "Install or repair the status light hooks for both Claude Code and Codex.",
    hookState: { current: "Hooks installed", outdated: "Hooks need updating", notInstalled: "Hooks not installed" },
    hookUnknown: "Reading hook status…",
    statuses: { running: "Running", interrupted: "Possibly interrupted", disconnected: "Not connected", expired: "Sign-in expired" },
    marketplace: "Get more AI tools in the plugin market",
    pluginDisabled: "Enable this plugin in the plugin market first.",
    legacySessions: "AI sessions", legacyConnect: "Connect AI tools",
  },
  ja: {
    display: "表示", alertsApproval: "通知と承認", title: "ツール",
    connection: "接続", sessions: "セッション", quota: "使用枠", reminders: "通知",
    quotaToggle: "Agent ページに使用枠リングを表示",
    hooks: "ステータスライトのフック", hooksHint: "Claude Code と Codex のステータスライトのフックを共にインストールまたは修復します。",
    hookState: { current: "フックはインストール済み", outdated: "フックの更新が必要", notInstalled: "フックは未インストール" },
    hookUnknown: "フックの状態を読み込み中…",
    statuses: { running: "実行中", interrupted: "中断された可能性あり", disconnected: "未接続", expired: "ログイン期限切れ" },
    marketplace: "プラグインマーケットで AI ツールを追加",
    pluginDisabled: "先にプラグインマーケットでこのプラグインを有効にしてください。",
    legacySessions: "AIセッション", legacyConnect: "AIツールを接続する",
  },
  ko: {
    display: "표시", alertsApproval: "알림 및 승인", title: "도구",
    connection: "연결", sessions: "세션", quota: "사용량", reminders: "알림",
    quotaToggle: "Agent 페이지에 사용량 링 표시",
    hooks: "상태 표시등 후크", hooksHint: "Claude Code와 Codex의 상태 표시등 후크를 함께 설치하거나 복구합니다.",
    hookState: { current: "후크 설치됨", outdated: "후크 업데이트 필요", notInstalled: "후크 미설치" },
    hookUnknown: "후크 상태 읽는 중…",
    statuses: { running: "실행 중", interrupted: "중단되었을 수 있음", disconnected: "연결 안 됨", expired: "로그인 만료" },
    marketplace: "플러그인 마켓에서 AI 도구 더 가져오기",
    pluginDisabled: "먼저 플러그인 마켓에서 이 플러그인을 활성화하세요.",
    legacySessions: "AI 세션", legacyConnect: "AI 도구 연결",
  },
  es: {
    display: "Visualización", alertsApproval: "Avisos y aprobaciones", title: "Herramientas",
    connection: "Conexión", sessions: "Sesiones", quota: "Cuota", reminders: "Avisos",
    quotaToggle: "Mostrar anillos de cuota en la página Agent",
    hooks: "Ganchos de la luz de estado", hooksHint: "Instala o repara los ganchos de la luz de estado de Claude Code y Codex a la vez.",
    hookState: { current: "Ganchos instalados", outdated: "Hay que actualizar los ganchos", notInstalled: "Ganchos sin instalar" },
    hookUnknown: "Leyendo el estado de los ganchos…",
    statuses: { running: "En ejecución", interrupted: "Posiblemente interrumpido", disconnected: "Sin conexión", expired: "Sesión de inicio expirada" },
    marketplace: "Obtener más herramientas de IA en el mercado de complementos",
    pluginDisabled: "Activa primero este complemento en el mercado.",
    legacySessions: "Sesiones de IA", legacyConnect: "Conecte herramientas de IA",
  },
} satisfies Record<"zh-CN" | "en" | "ja" | "ko" | "es", AiToolsText>;
