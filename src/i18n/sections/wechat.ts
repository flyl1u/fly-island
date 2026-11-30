export type WechatText = {
  desktopOnly: string;
  receive: string;
  pause: string;
  open: string;
  /** Under the WeChat tab's icon, which opens WeChat. */
  clickToOpen: string;
  noReminders: string;
  messageList: string;
  openFrom: (contact: string) => string;
  jumpUnavailable: string;
  /** Codes returned by open_wechat / open_wechat_conversation (wechat_reminders/launch.rs). */
  openErrors: Record<"not-installed" | "no-main-window" | "restore-failed" | "launch-failed", string>;
  showPreview: string;
  previewHint: string;
  previewRisk: string;
  hideMinimizedTaskbar: string;
  hideMinimizedTaskbarHint: string;
  previewStatus: Record<"off" | "waiting" | "ready" | "tray" | "unsupported" | "unavailable", string>;
  status: {
    disabled: string;
    waiting: string;
    listening: string;
    error: string;
  };
};

export const zhCN: WechatText = {
  desktopOnly: "请在 Windows 桌面版中使用微信提醒。",
  receive: "接收微信提醒",
  pause: "暂停微信提醒",
  open: "打开微信",
  clickToOpen: "点击打开微信",
  noReminders: "暂无提醒",
  messageList: "微信消息摘要",
  openFrom: (contact) => `打开微信中的「${contact}」会话`,
  jumpUnavailable: "已打开微信，未能定位该会话。请在微信聊天列表中打开。",
  openErrors: {
    "not-installed": "没有找到桌面版微信。请先安装并打开微信。",
    "no-main-window": "微信已在运行，但没有找到主窗口。请从系统托盘打开微信。",
    "restore-failed": "未能唤回微信窗口。请双击系统托盘中的微信图标。",
    "launch-failed": "未能启动微信。请手动打开微信。",
  },
  showPreview: "显示联系人和消息内容",
  previewHint: "将微信留在「聊天」页。摘要只显示普通联系人、群聊和文件传输助手，公众号、订阅号、服务号等官方账号会被过滤；点右上角「×」收起后仍可收到摘要，内容只保存在本机内存中。",
  previewRisk: "这是非官方功能，会临时修改微信进程中的辅助功能标志，可能导致客户端异常、升级后失效或触发微信账号限制。",
  hideMinimizedTaskbar: "最小化时隐藏微信任务栏图标",
  hideMinimizedTaskbarHint: "用「−」最小化微信后隐藏任务栏图标，同时保留消息摘要。",
  previewStatus: {
    off: "消息摘要已关闭。",
    waiting: "等待已登录的微信主窗口。",
    ready: "已连接微信会话列表。",
    tray: "微信已在系统托盘中。重新打开一次微信可恢复摘要。",
    unsupported: "当前微信版本无法启用摘要，仍可接收普通提醒。",
    unavailable: "暂时读不到会话列表。请在微信切到「聊天」页后最小化，普通提醒仍可接收。",
  },
  status: {
    disabled: "已暂停",
    waiting: "连接中",
    listening: "已连接",
    error: "连接失败，正在重试",
  },
};

export const en: WechatText = {
  desktopOnly: "Use the Windows desktop app for WeChat reminders.",
  receive: "Receive WeChat reminders",
  pause: "Pause WeChat reminders",
  open: "Open WeChat",
  clickToOpen: "Click to open WeChat",
  noReminders: "No reminders",
  messageList: "WeChat message previews",
  openFrom: (contact) => `Open the conversation with ${contact} in WeChat`,
  jumpUnavailable: "WeChat opened. Find the conversation in its chat list.",
  openErrors: {
    "not-installed": "WeChat for Windows was not found. Install and open WeChat first.",
    "no-main-window": "WeChat is running, but its main window was not found. Open WeChat from the system tray.",
    "restore-failed": "Couldn't bring WeChat back. Double-click the WeChat icon in the system tray.",
    "launch-failed": "Couldn't start WeChat. Open WeChat yourself.",
  },
  showPreview: "Show contacts and message content",
  previewHint: "Leave WeChat on Chats. Previews show contacts, group chats and File Transfer Assistant only; public and service accounts are filtered out. They remain available after you click Close (×) and stay in memory on this device.",
  previewRisk: "This unofficial feature temporarily changes an accessibility flag in the WeChat process. It may affect client stability, stop working after an update, or trigger WeChat account restrictions.",
  hideMinimizedTaskbar: "Hide the WeChat taskbar button when minimized",
  hideMinimizedTaskbarHint: "Click Minimize (−) in WeChat to hide its taskbar button and keep message previews available.",
  previewStatus: {
    off: "Message previews are off.",
    waiting: "Waiting for the signed-in WeChat window.",
    ready: "Connected to the WeChat chat list.",
    tray: "WeChat is in the system tray. Open WeChat once to resume previews.",
    unsupported: "This WeChat version cannot provide previews. Basic reminders are still available.",
    unavailable: "The chat list is unavailable. Switch WeChat to Chats, then minimize it. Basic reminders are still available.",
  },
  status: {
    disabled: "Paused",
    waiting: "Connecting",
    listening: "Connected",
    error: "Connection failed, retrying",
  },
};

export const es: WechatText = {
  desktopOnly: "Usá la app de escritorio para Windows para recibir avisos de WeChat.",
  receive: "Recibir avisos de WeChat",
  pause: "Pausar avisos de WeChat",
  open: "Abrir WeChat",
  clickToOpen: "Hacé clic para abrir WeChat",
  noReminders: "Sin avisos",
  messageList: "Vista previa de mensajes de WeChat",
  openFrom: (contact) => `Abrir la conversación con ${contact} en WeChat`,
  jumpUnavailable: "WeChat se abrió. Buscá la conversación en su lista de chats.",
  openErrors: {
    "not-installed": "No se encontró WeChat para Windows. Instalá y abrí WeChat primero.",
    "no-main-window": "WeChat está abierto, pero no se encontró su ventana principal. Abrí WeChat desde la bandeja del sistema.",
    "restore-failed": "No se pudo traer de vuelta WeChat. Hacé doble clic en el ícono de WeChat en la bandeja del sistema.",
    "launch-failed": "No se pudo iniciar WeChat. Abrilo vos manualmente.",
  },
  showPreview: "Mostrar contactos y contenido de los mensajes",
  previewHint: "Dejá WeChat en Chats. La vista previa muestra solo contactos, chats de grupo y File Transfer Assistant; las cuentas públicas y de servicio se filtran. Sigue disponible después de hacer clic en Cerrar (×) y se guarda solo en la memoria de este dispositivo.",
  previewRisk: "Esta función no oficial cambia por un momento una marca de accesibilidad en el proceso de WeChat. Puede afectar la estabilidad del cliente, dejar de funcionar después de una actualización o provocar restricciones en tu cuenta de WeChat.",
  hideMinimizedTaskbar: "Ocultar el botón de WeChat en la barra de tareas al minimizar",
  hideMinimizedTaskbarHint: "Hacé clic en Minimizar (−) en WeChat para ocultar su botón en la barra de tareas y mantener la vista previa de mensajes.",
  previewStatus: {
    off: "La vista previa de mensajes está desactivada.",
    waiting: "Esperando la ventana de WeChat con sesión iniciada.",
    ready: "Conectado a la lista de chats de WeChat.",
    tray: "WeChat está en la bandeja del sistema. Abrí WeChat una vez para reanudar la vista previa.",
    unsupported: "Esta versión de WeChat no permite la vista previa. Los avisos básicos siguen disponibles.",
    unavailable: "La lista de chats no está disponible. Cambiá WeChat a Chats y luego minimizalo. Los avisos básicos siguen disponibles.",
  },
  status: {
    disabled: "En pausa",
    waiting: "Conectando",
    listening: "Conectado",
    error: "Falló la conexión, reintentando",
  },
};
