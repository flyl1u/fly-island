export type SettingsMessageSourcesText = {
  previewTitle: string;
  previewSeconds: string;
  autoExpand: string;
  autoExpandHint: string;
  previewSampleTitle: string;
  previewSampleBody: string;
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
  captureTitle: string;
  captureFindApp: string;
  captureRemove: string;
  captureSystem: string;
  captureLocalHint: string; captureEnable: string; captureSave: string; captureReset: string; captureSoundTitle: string; captureSoundMode: string; captureSoundAgent: string; captureSoundCustom: string; captureSoundOff: string; captureSoundFollow: string; captureSoundUpload: string; captureSoundPreview: string; historyTitle: string; historyClear: string; historyEmpty: string; captureKeywords: string; captureAdd: string; filteredTitle: string; filteredClear: string; filteredEmpty: string;
};

export const zhCN: SettingsMessageSourcesText = {
  previewTitle: "岛上通知",
  previewSeconds: "停留时长",
  autoExpand: "长消息自动展开",
  autoExpandHint: "收到较长的通知时，岛屿随文字变宽变高，直接在岛上读完、选中复制；超过上限后可滚动阅读。",
  previewSampleTitle: "示例通知",
  previewSampleBody: "明天下午三点在二楼会议室讨论新版设计。请带上本周的草稿和反馈，我们会一起确认哪些地方还需要调整。\n\n如果不能到场，请提前把意见发到项目群。会后会分享会议纪要和下一步安排。",
  expandMaxWidth: "最大宽度",
  expandMaxHeight: "最大高度",
  expandSeconds: "展开时停留",
  gameNotices: "仍显示通知",
  gameNoticesHint: "全屏游戏时也在岛上显示通知，只做显示：不抢焦点，鼠标点击会穿过岛屿落到游戏里。",
  gameNoticeSeconds: "通知停留时长",
  autoCopyOtp: "自动复制验证码",
  captureTitle: "Windows 通知捕获",
  captureFindApp: "搜索应用",
  captureRemove: "移除",
  captureSystem: "打开 Windows 通知设置",
  captureLocalHint: "只记录所选应用的通知，最近 200 条保存在本机。系统横幅和声音在 Windows 中设置。",
  captureEnable: "启用通知捕获", captureSave: "保存", captureReset: "重置", captureSoundTitle: "捕获通知声", captureSoundMode: "通知声", captureSoundAgent: "智能体完成音", captureSoundCustom: "自定义音频", captureSoundOff: "关闭", captureSoundFollow: "跟随全局", captureSoundUpload: "上传音频", captureSoundPreview: "试听", historyTitle: "通知历史", historyClear: "清空历史", historyEmpty: "暂无通知历史", captureKeywords: "过滤关键字(每行一个)", captureAdd: "添加应用", filteredTitle: "被过滤的通知", filteredClear: "清空", filteredEmpty: "暂无被过滤的通知",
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
  previewSampleTitle: "Sample notification",
  previewSampleBody: "The design review starts tomorrow at 3 p.m. in the second-floor meeting room. Please bring your latest draft and feedback so we can agree on what still needs work.\n\nIf you cannot attend, share your notes with the project group ahead of time. We will post a recap and the next steps after the review.",
  expandMaxWidth: "Maximum width",
  expandMaxHeight: "Maximum height",
  expandSeconds: "Expanded duration",
  gameNotices: "Still show notifications",
  gameNoticesHint: "Shows notifications on the island during full-screen games, for display only: it never takes the focus, and clicks pass through to the game.",
  gameNoticeSeconds: "Notification duration",
  autoCopyOtp: "Auto-copy verification codes",
  captureTitle: "Windows notification capture",
  captureFindApp: "Find an app",
  captureRemove: "Remove",
  captureSystem: "Open Windows notification settings",
  captureLocalHint: "Fly Island keeps up to 200 notifications from selected apps on this device. Manage system banners and sounds in Windows.",
  captureEnable: "Enable notification capture", captureSave: "Save", captureReset: "Reset", captureSoundTitle: "Capture notification sound", captureSoundMode: "Sound", captureSoundAgent: "Agent completion sound", captureSoundCustom: "Custom audio", captureSoundOff: "Off", captureSoundFollow: "Follow global", captureSoundUpload: "Upload audio", captureSoundPreview: "Preview", historyTitle: "Notification history", historyClear: "Clear history", historyEmpty: "No notifications yet", captureKeywords: "Filter keywords (one per line)", captureAdd: "Add app", filteredTitle: "Filtered notifications", filteredClear: "Clear", filteredEmpty: "No filtered notifications",
  qqTitle: "QQ notifications",
  qqHint: "Reads the title and preview of QQ messages from Windows notifications and keeps them in memory for this run only. QQ must be signed in with system notifications on.",
  telegramReceive: "Receive TG notifications",
  telegramHint: "In Telegram Desktop under Notifications and Sounds, enable desktop notifications and use Windows notifications. Click an island notification to open its chat. Previews are kept in memory.",
  telegramAccess: "Windows notification access",
  wechatTitle: "WeChat reminders",
  wechatHint: "Watches WeChat desktop taskbar reminders; with message previews on, it reads only contacts, group chats and File Transfer Assistant and hides official accounts such as public and service accounts. WeChat must stay signed in.",
};
