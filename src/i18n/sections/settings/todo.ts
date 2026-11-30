export type SettingsTodoText = {
  collapsedTitle: string;
  rotateTodos: string;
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
  rotateTodos: "轮换显示",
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
  rotateTodos: "Rotate todos",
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
