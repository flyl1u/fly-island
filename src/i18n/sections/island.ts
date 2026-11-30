export type IslandText = {
  appName: string;
  focusing: (taskTitle: string) => string;
  pendingTodos: (count: number) => string;
  agentSession: (provider: string, title: string) => string;
  openMusic: string;
  collapse: string;
  collapseIsland: string;
  minimizeToTray: string;
  tuckToTop: string;
  resetPosition: string;
  resetPositionLabel: string;
  /** The settings button while its red dot leads to the community group in About. */
  settingsWithNews: string;
  editor: string;
  todoList: string;
  todoListWithUpdate: string;
  music: string;
  clipboardHistory: string;
  shelf: string;
  /** Short page names in the tips above the header dots. */
  pageNames: { todo: string; music: string; clipboard: string; shelf: string; translation: string; battery: string };
  agentPage: string;
  /** The collapsed island's accessible name while it shows the lyric line. */
  collapsedLyricsLabel: string;
  calendar: string;
  shelfCount: (count: number) => string;
  layoutEditor: string;
};

export const zhCN: IslandText = {
  appName: "fly-island",
  focusing: (taskTitle) => `正在专注：${taskTitle}`,
  pendingTodos: (count) => `剩余${count}个待办`,
  agentSession: (provider, title) => `${provider} 正在处理：${title}`,
  openMusic: "打开音乐控制",
  collapse: "收起",
  collapseIsland: "收起岛屿",
  minimizeToTray: "最小化到托盘",
  tuckToTop: "收起到屏幕顶部",
  resetPosition: "复位",
  resetPositionLabel: "回到主屏顶部居中",
  settingsWithNews: "设置（关于里有新内容）",
  editor: "岛屿编辑",
  todoList: "任务清单",
  todoListWithUpdate: "任务清单（有新版本）",
  music: "Music",
  clipboardHistory: "剪贴板历史",
  shelf: "文件中转",
  pageNames: { todo: "待办", music: "音乐", clipboard: "剪贴板", shelf: "文件中转", translation: "翻译", battery: "电池" },
  agentPage: "AI Agent",
  collapsedLyricsLabel: "歌词",
  calendar: "日历",
  shelfCount: (count) => `文件中转里有 ${count} 个文件`,
  layoutEditor: "布局编辑",
};

export const en: IslandText = {
  appName: "fly-island",
  focusing: (taskTitle) => `Focusing: ${taskTitle}`,
  pendingTodos: (count) => (count === 1 ? "1 todo left" : `${count} todos left`),
  agentSession: (provider, title) => `${provider} is working on: ${title}`,
  openMusic: "Open music controls",
  collapse: "Collapse",
  collapseIsland: "Collapse island",
  minimizeToTray: "Minimize to tray",
  tuckToTop: "Tuck to top edge",
  resetPosition: "Reset",
  resetPositionLabel: "Reset island to the top center of the primary screen",
  settingsWithNews: "Settings (something new in About)",
  editor: "Island editor",
  todoList: "Tasks",
  todoListWithUpdate: "Tasks (update available)",
  music: "Music",
  clipboardHistory: "Clipboard history",
  shelf: "File shelf",
  pageNames: { todo: "Todo", music: "Music", clipboard: "Clipboard", shelf: "File shelf", translation: "Translate", battery: "Battery" },
  agentPage: "AI Agent",
  collapsedLyricsLabel: "Lyrics",
  calendar: "Calendar",
  shelfCount: (count) => (count === 1 ? "1 file on the shelf" : `${count} files on the shelf`),
  layoutEditor: "Layout editor",
};

export const es: IslandText = {
  appName: "fly-island",
  focusing: (taskTitle) => `Enfocado en: ${taskTitle}`,
  pendingTodos: (count) => (count === 1 ? "Queda 1 pendiente" : `Quedan ${count} pendientes`),
  agentSession: (provider, title) => `${provider} está trabajando en: ${title}`,
  openMusic: "Abrir controles de música",
  collapse: "Contraer",
  collapseIsland: "Contraer la isla",
  minimizeToTray: "Minimizar a la bandeja",
  tuckToTop: "Esconder en el borde superior",
  resetPosition: "Restablecer",
  resetPositionLabel: "Llevar la isla al centro superior de la pantalla principal",
  settingsWithNews: "Ajustes, hay algo nuevo en Acerca de",
  editor: "Editor de la isla",
  todoList: "Tareas",
  todoListWithUpdate: "Tareas, hay una actualización",
  music: "Música",
  clipboardHistory: "Historial del portapapeles",
  shelf: "Estante de archivos",
  pageNames: { todo: "Pendientes", music: "Música", clipboard: "Portapapeles", shelf: "Estante de archivos", translation: "Traducir", battery: "Batería" },
  agentPage: "Agente de IA",
  collapsedLyricsLabel: "Letra",
  calendar: "Calendario",
  shelfCount: (count) => (count === 1 ? "1 archivo en el estante" : `${count} archivos en el estante`),
  layoutEditor: "Editor de diseño",
};
