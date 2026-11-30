export type SettingsMessageSourcesText = {
  previewTitle: string;
  previewSeconds: string;
  autoExpand: string;
  autoExpandHint: string;
  expandMaxWidth: string;
  expandMaxHeight: string;
  expandSeconds: string;
  gameNotices: string;
  gameNoticesHint: string;
  gameNoticeSeconds: string;
  qqTitle: string;
  qqHint: string;
  telegramReceive: string;
  telegramHint: string;
  telegramAccess: string;
  wechatTitle: string;
  wechatHint: string;
  autoCopyOtp: string;
};

export const zhCN: SettingsMessageSourcesText = {
  previewTitle: "岛上通知",
  previewSeconds: "停留时长",
  autoExpand: "长消息自动展开",
  autoExpandHint: "收到较长的通知时，岛屿随文字变宽变高，直接在岛上读完、选中复制；超过上限后可滚动阅读。",
  expandMaxWidth: "最大宽度",
  expandMaxHeight: "最大高度",
  expandSeconds: "展开时停留",
  gameNotices: "仍显示通知",
  gameNoticesHint: "全屏游戏时也在岛上显示通知，只做显示：不抢焦点，鼠标点击会穿过岛屿落到游戏里。",
  gameNoticeSeconds: "通知停留时长",
  autoCopyOtp: "自动复制验证码",
  qqTitle: "QQ 通知",
  qqHint: "通过 Windows 通知读取 QQ 消息的标题和预览，只保留在本次运行的内存中。需要 QQ 已登录并开启系统通知。",
  telegramReceive: "接收 TG 通知",
  telegramHint: "在 Telegram Desktop 的「通知和声音」中开启桌面通知并使用 Windows 通知。点击小岛里的消息可打开对应对话，通知内容只保留在内存中。",
  telegramAccess: "Windows 通知访问权限",
  wechatTitle: "微信提醒",
  wechatHint: "监听电脑版微信任务栏提醒；开启消息摘要后只读取普通联系人、群聊和文件传输助手，不展示公众号、订阅号、服务号等官方账号。需要微信保持登录。",
};

export const en: SettingsMessageSourcesText = {
  previewTitle: "Island notifications",
  previewSeconds: "Display duration",
  autoExpand: "Expand long messages",
  autoExpandHint: "A longer notification grows the island with its text, so you can read and copy it right there; past the limit it scrolls.",
  expandMaxWidth: "Maximum width",
  expandMaxHeight: "Maximum height",
  expandSeconds: "Expanded duration",
  gameNotices: "Still show notifications",
  gameNoticesHint: "Shows notifications on the island during full-screen games, for display only: it never takes the focus, and clicks pass through to the game.",
  gameNoticeSeconds: "Notification duration",
  autoCopyOtp: "Auto-copy verification codes",
  qqTitle: "QQ notifications",
  qqHint: "Reads the title and preview of QQ messages from Windows notifications and keeps them in memory for this run only. QQ must be signed in with system notifications on.",
  telegramReceive: "Receive TG notifications",
  telegramHint: "In Telegram Desktop under Notifications and Sounds, enable desktop notifications and use Windows notifications. Click an island notification to open its chat. Previews are kept in memory.",
  telegramAccess: "Windows notification access",
  wechatTitle: "WeChat reminders",
  wechatHint: "Watches WeChat desktop taskbar reminders; with message previews on, it reads only contacts, group chats and File Transfer Assistant and hides official accounts such as public and service accounts. WeChat must stay signed in.",
};

export const es: SettingsMessageSourcesText = {
  previewTitle: "Notificaciones en la isla",
  previewSeconds: "Tiempo en pantalla",
  autoExpand: "Expandir mensajes largos",
  autoExpandHint: "Una notificación más larga agranda la isla con su texto, para que la leás y copiés ahí mismo. Si pasa del límite, se desplaza.",
  expandMaxWidth: "Ancho máximo",
  expandMaxHeight: "Alto máximo",
  expandSeconds: "Tiempo expandida",
  gameNotices: "Mostrar notificaciones igual",
  gameNoticesHint: "Muestra notificaciones en la isla durante juegos en pantalla completa, solo para ver: nunca toma el foco y los clics pasan al juego.",
  gameNoticeSeconds: "Tiempo de la notificación",
  autoCopyOtp: "Copiar códigos de verificación automáticamente",
  qqTitle: "Notificaciones de QQ",
  qqHint: "Lee el título y la vista previa de los mensajes de QQ desde las notificaciones de Windows y los guarda en memoria solo mientras la app está abierta. QQ tiene que tener la sesión iniciada y las notificaciones del sistema activadas.",
  telegramReceive: "Recibir notificaciones de TG",
  telegramHint: "En Telegram Desktop, en Notificaciones y sonidos, activá las notificaciones de escritorio y usá las notificaciones de Windows. Tocá una notificación en la isla para abrir su chat. Las vistas previas se guardan en memoria.",
  telegramAccess: "Acceso a notificaciones de Windows",
  wechatTitle: "Avisos de WeChat",
  wechatHint: "Vigila los avisos de WeChat de escritorio en la barra de tareas. Con las vistas previas activadas, solo lee contactos, chats de grupo y File Transfer Assistant, y oculta cuentas oficiales como las públicas y de servicio. WeChat tiene que seguir con la sesión iniciada.",
};
