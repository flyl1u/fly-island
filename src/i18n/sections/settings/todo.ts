export type SettingsTodoText = {
  iconTitle: string;
  iconCustom: string;
  iconUpload: string;
  iconTemplate: string;
  iconDelete: string;
  iconDeleteTitle: string;
  cancel: string;
  iconTemplateSaved: (path: string) => string;
  iconTemplateFailed: string;
  iconTooLarge: string;
  iconInvalid: string;
  iconCustomItem: (n: number) => string;
  iconLibraryFull: (max: number) => string;
  iconStyles: Record<"G" | "H" | "I" | "B" | "F" | "N", string>;
  collapsedTitle: string;
  rotationTitle: string;
  rotateTodos: string;
  rotationDescription: string;
  rotationMode: string;
  switchMode: string;
  scrollMode: string;
  rotationSeconds: string;
  scrollSpeed: string;
  scrollSpeedValue: (value: number) => string;
  timerTitle: string;
  focusTimer: string;
  focusTimerDescription: string;
  timerReminder: string;
  timerReminderDescription: string;
  timerReminderSound: string;
  dragToReorder: string;
  dragToReorderDescription: string;
  title: string;
  carryOverIncomplete: string;
  scheduledReminders: string;
  scheduledRemindersDescription: string;
  visibleRows: string;
};

export const zhCN: SettingsTodoText = {
  collapsedTitle: "折叠岛屿",
  iconTitle: "待办图标",
  iconCustom: "自定义 SVG",
  iconUpload: "上传 SVG",
  iconTemplate: "下载模板",
  iconDelete: "删除 SVG",
  iconDeleteTitle: "删除自定义 SVG？",
  cancel: "取消",
  iconTemplateSaved: (path) => `模板已保存到 ${path}`,
  iconTemplateFailed: "无法保存 SVG 模板，请选择可写入的位置。",
  iconTooLarge: "SVG 文件须在 24 KB 以内。",
  iconInvalid: "无法读取这个图标。请用模板检查数字标记和 SVG 格式。",
  iconCustomItem: (n) => `自定义图标 ${n}`,
  iconLibraryFull: (max) => `最多保存 ${max} 个自定义图标，请先删除不用的。`,
  iconStyles: { G: "红字线圈本", H: "简洁线圈本", I: "单色线圈本", B: "红字横线本", F: "单色侧装本", N: "书签线圈本" },
  rotationTitle: "任务显示",
  rotateTodos: "待办任务轮换显示",
  rotationDescription: "收起岛会轮换显示已开始且未完成的待办任务。",
  rotationMode: "轮换方式",
  switchMode: "切换",
  scrollMode: "滚动",
  rotationSeconds: "每条停留",
  scrollSpeed: "滚动速度",
  scrollSpeedValue: (value) => `${value} 像素/秒`,
  timerTitle: "番茄钟",
  focusTimer: "启用番茄钟",
  focusTimerDescription: "点待办旁的怀表开始倒计时。多项待办可同时计时，各自到点提醒。",
  timerReminder: "结束前提醒",
  timerReminderDescription: "开始计时时可以选择剩余多少分钟时提醒：岛屿收起时弹出提示，待办文字闪烁、时间变红。",
  timerReminderSound: "提醒时播放声音",
  dragToReorder: "拖动调整顺序",
  dragToReorderDescription: "按住待办右侧的手柄上下拖动",
  title: "任务",
  carryOverIncomplete: "自动将未完成任务写入下一天",
  scheduledReminders: "计划待办提醒",
  scheduledRemindersDescription: "添加待办时可选提醒时间。到点响一声，并在岛屿可见时打开待办。",
  visibleRows: "一次显示几条",
};

export const en: SettingsTodoText = {
  collapsedTitle: "Collapsed island",
  iconTitle: "Todo icon",
  iconCustom: "Custom SVG",
  iconUpload: "Upload SVG",
  iconTemplate: "Download template",
  iconDelete: "Delete SVG",
  iconDeleteTitle: "Delete the custom SVG?",
  cancel: "Cancel",
  iconTemplateSaved: (path) => `Template saved to ${path}`,
  iconTemplateFailed: "The SVG template could not be saved. Choose a location you can write to.",
  iconTooLarge: "Choose an SVG up to 24 KB.",
  iconInvalid: "Could not read this icon. Check the count marker and SVG format against the template.",
  iconCustomItem: (n) => `Custom icon ${n}`,
  iconLibraryFull: (max) => `Up to ${max} custom icons can be saved. Delete one you no longer use first.`,
  iconStyles: { G: "Spiral with red number", H: "Simple spiral", I: "Monochrome spiral", B: "Ruled with red number", F: "Monochrome side-bound", N: "Spiral with bookmark" },
  rotationTitle: "Task display",
  rotateTodos: "Rotate active todos",
  rotationDescription: "The collapsed island cycles through tasks you’ve started and haven’t completed.",
  rotationMode: "Rotation mode",
  switchMode: "Switch",
  scrollMode: "Scroll",
  rotationSeconds: "Time per todo",
  scrollSpeed: "Scroll speed",
  scrollSpeedValue: (value) => `${value} px/s`,
  timerTitle: "Focus timer",
  focusTimer: "Use the focus timer",
  focusTimerDescription: "Use the watch beside a todo to start a countdown. Each todo can run its own timer and alert.",
  timerReminder: "Remind before the end",
  timerReminderDescription: "When starting a timer, choose how many minutes before the end to be reminded: the collapsed island shows a notice, the todo flashes and its time turns red.",
  timerReminderSound: "Play a sound with the reminder",
  dragToReorder: "Drag to reorder",
  dragToReorderDescription: "Hold the handle on the right of a todo and drag it up or down",
  title: "Tasks",
  carryOverIncomplete: "Carry unfinished tasks to next day",
  scheduledReminders: "Scheduled task reminders",
  scheduledRemindersDescription: "Set an optional time when adding a task. It chimes when due and opens Todos if the island is visible.",
  visibleRows: "Visible rows",
};
