export type SettingsLayoutText = {
  title: string;
  opacity: string;
  launchAtStartup: string;
  launchAtStartupDisabledHint: string;
  autoTuck: string;
  autoTuckHint: string;
  neverAutoTuck: string;
  neverAutoTuckHint: string;
  neverAutoTuckOverrides: string;
  browserAutoTuck: string;
  browserAutoTuckHint: string;
  browserAutoTuckDelay: string;
  browserAutoTuckDelayHint: string;
  browserAutoTuckClickToOpen: string;
  browserAutoTuckClickToOpenHint: string;
  /** Game mode: quiet while a full-screen app (usually a game) is in front. */
  gameTitle: string;
  gameQuiet: string;
  gameQuietHint: string;
  resetToDefault: string;
};

export const zhCN: SettingsLayoutText = {
  title: "尺寸与位置",
  opacity: "不透明度",
  launchAtStartup: "开机自启动",
  launchAtStartupDisabledHint: "Windows 启动应用已将 Fly Island 禁用；请在任务管理器的启动应用中重新启用。",
  autoTuck: "闲置时贴边隐藏",
  autoTuckHint: "收起的岛屿一段时间没有操作后，贴到屏幕顶部，只露出一条边。",
  neverAutoTuck: "永远不自动贴边",
  neverAutoTuckHint: "只有点减号或在收起的岛屿上右键，才会贴边；闲置、游戏模式、浏览器等都不会自动收起。",
  neverAutoTuckOverrides: "已开启“永远不自动贴边”，此项不生效。",
  browserAutoTuck: "浏览器打开时自动贴边",
  browserAutoTuckHint: "浏览器在岛屿所在屏幕的前台时，自动将岛屿贴边隐藏。",
  browserAutoTuckDelay: "鼠标停留后展开",
  browserAutoTuckDelayHint: "浏览器在前台时岛屿会立即贴边；可拖动滑块或输入秒数，鼠标停留达到时长后才会露出并展开。",
  browserAutoTuckClickToOpen: "点击贴边岛屿展开",
  browserAutoTuckClickToOpenHint: "开启后，浏览器在前台时需点击贴边岛屿才会展开；上方时长设置会停用。",
  gameTitle: "游戏模式",
  gameQuiet: "全屏时免打扰",
  gameQuietHint: "全屏游戏、视频或演示在前台时，岛屿不悬停展开、不抢焦点、不弹消息。",
  resetToDefault: "恢复默认值",
};

export const en: SettingsLayoutText = {
  title: "Size & position",
  opacity: "Opacity",
  launchAtStartup: "Launch at startup",
  launchAtStartupDisabledHint: "Windows Startup Apps has disabled Fly Island; re-enable it in Task Manager.",
  autoTuck: "Tuck to the edge when idle",
  autoTuckHint: "After a while without use, the collapsed island slides up to the top of the screen and shows only an edge.",
  neverAutoTuck: "Never tuck automatically",
  neverAutoTuckHint: "The island tucks only when you click the minus button or right-click the collapsed island; idle time, game mode and browsers never tuck it.",
  neverAutoTuckOverrides: "“Never tuck automatically” is on, so this has no effect.",
  browserAutoTuck: "Tuck to the edge when a browser opens",
  browserAutoTuckHint: "Tuck the island while a browser is in the foreground on its monitor.",
  browserAutoTuckDelay: "Hover before revealing",
  browserAutoTuckDelayHint: "The island tucks as soon as a browser is in front. Drag the slider or enter a time; it reveals and opens after the pointer stays this long.",
  browserAutoTuckClickToOpen: "Click the tucked island to open",
  browserAutoTuckClickToOpenHint: "When enabled, click the tucked island to open it while a browser is in front; the dwell-time setting above is disabled.",
  gameTitle: "Game mode",
  gameQuiet: "Quiet in full screen",
  gameQuietHint: "While a full-screen game, video or slideshow is in front, the island doesn't open on hover, take the focus or pop up messages.",
  resetToDefault: "Reset to default",
};

export const es: SettingsLayoutText = {
  title: "Tamaño y posición",
  opacity: "Opacidad",
  launchAtStartup: "Abrir al iniciar Windows",
  launchAtStartupDisabledHint: "Las aplicaciones de inicio de Windows desactivaron Fly Island. Volvé a activarla en el Administrador de tareas.",
  autoTuck: "Esconder en el borde sin uso",
  autoTuckHint: "Después de un rato sin uso, la isla contraída sube al borde superior de la pantalla y solo se ve una orilla.",
  neverAutoTuck: "Nunca esconder automáticamente",
  neverAutoTuckHint: "La isla solo se esconde cuando tocás el botón de menos o hacés clic derecho sobre la isla contraída. El tiempo sin uso, el modo juego y los navegadores nunca la esconden.",
  neverAutoTuckOverrides: "«Nunca esconder automáticamente» está activado, así que esto no tiene efecto.",
  browserAutoTuck: "Esconder en el borde al abrir un navegador",
  browserAutoTuckHint: "Esconde la isla mientras un navegador está al frente en su pantalla.",
  browserAutoTuckDelay: "Pasar el cursor antes de mostrar",
  browserAutoTuckDelayHint: "La isla se esconde apenas un navegador queda al frente. Mové el control o escribí un tiempo: se muestra y se abre cuando el puntero se queda ese tiempo.",
  browserAutoTuckClickToOpen: "Tocar la isla escondida para abrirla",
  browserAutoTuckClickToOpenHint: "Si está activado, tocá la isla escondida para abrirla mientras un navegador está al frente. El tiempo de espera de arriba se desactiva.",
  gameTitle: "Modo juego",
  gameQuiet: "Silencio en pantalla completa",
  gameQuietHint: "Mientras un juego, video o presentación en pantalla completa está al frente, la isla no se abre al pasar el cursor, no toma el foco ni muestra mensajes.",
  resetToDefault: "Volver a lo predeterminado",
};
