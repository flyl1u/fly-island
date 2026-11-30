export type TodoText = {
  empty: string;
  /** The one todo a new user finds on the island, so it does not look empty on first launch. */
  welcome: string;
  complete: string;
  markIncomplete: string;
  /** Screen-reader label pairing an action with the task it targets. */
  actionOnTask: (action: string, taskTitle: string) => string;
  editTitle: string;
  start: string;
  stop: string;
  chooseDuration: string;
  countdown: string;
  minutes: (count: number) => string;
  minutesUnit: string;
  remindBefore: string;
  remindHint: string;
  remindUnit: string;
  remindOff: string;
  changeDuration: (minutes: number) => string;
  startFor: (minutes: number) => string;
  remainingTime: (time: string) => string;
  timeUp: string;
  repeatTimer: string;
  delete: string;
  deleteTask: (taskTitle: string) => string;
  reorderTask: (taskTitle: string) => string;
};

export const zhCN: TodoText = {
  empty: "今天还很轻",
  welcome: "你好，在这里写下点什么吧",
  complete: "完成",
  markIncomplete: "标记未完成",
  actionOnTask: (action, taskTitle) => `${action}：${taskTitle}`,
  editTitle: "编辑任务名",
  start: "开始",
  stop: "结束",
  chooseDuration: "选择待办时长",
  countdown: "待办倒计时",
  minutes: (count) => `${count} 分钟`,
  minutesUnit: "分钟",
  remindBefore: "结束前几分钟提醒，0 为不提醒",
  remindHint: "结束前提醒：剩余这么多分钟时提醒你",
  remindUnit: "分钟前提醒",
  remindOff: "不提醒",
  changeDuration: (minutes) => `倒计时 ${minutes} 分钟：点击设置并开始`,
  startFor: (minutes) => `开始 ${minutes} 分钟`,
  remainingTime: (time) => `剩余 ${time}`,
  timeUp: "时间到",
  repeatTimer: "再来一轮",
  delete: "删除",
  deleteTask: (taskTitle) => `删除：${taskTitle}`,
  reorderTask: (taskTitle) => `拖动排序：${taskTitle}`,
};

export const en: TodoText = {
  empty: "A light day so far",
  welcome: "Hi there, write something down here",
  complete: "Complete",
  markIncomplete: "Mark incomplete",
  actionOnTask: (action, taskTitle) => `${action}: ${taskTitle}`,
  editTitle: "Edit task name",
  start: "Start",
  stop: "Stop",
  chooseDuration: "Choose task duration",
  countdown: "Task countdown",
  minutes: (count) => `${count} min`,
  minutesUnit: "min",
  remindBefore: "Minutes before the end to remind, 0 for none",
  remindHint: "Reminder before the end: when this many minutes are left",
  remindUnit: "min before",
  remindOff: "No reminder",
  changeDuration: (minutes) => `Countdown ${minutes} min: click to set and start`,
  startFor: (minutes) => `Start ${minutes} min`,
  remainingTime: (time) => `${time} remaining`,
  timeUp: "Time’s up",
  repeatTimer: "Another round",
  delete: "Delete",
  deleteTask: (taskTitle) => `Delete: ${taskTitle}`,
  reorderTask: (taskTitle) => `Reorder: ${taskTitle}`,
};

export const es: TodoText = {
  empty: "Un día tranquilo por ahora",
  welcome: "Hola, anotá algo acá",
  complete: "Completar",
  markIncomplete: "Marcar como pendiente",
  actionOnTask: (action, taskTitle) => `${action}: ${taskTitle}`,
  editTitle: "Editar el nombre de la tarea",
  start: "Iniciar",
  stop: "Detener",
  chooseDuration: "Elegir la duración de la tarea",
  countdown: "Cuenta regresiva de la tarea",
  minutes: (count) => `${count} min`,
  minutesUnit: "min",
  remindBefore: "Minutos antes del final para avisar, 0 para ninguno",
  remindHint: "Aviso antes del final: cuando queden estos minutos",
  remindUnit: "min antes",
  remindOff: "Sin aviso",
  changeDuration: (minutes) => `Cuenta regresiva de ${minutes} min: tocá para ajustar e iniciar`,
  startFor: (minutes) => `Iniciar ${minutes} min`,
  remainingTime: (time) => `Quedan ${time}`,
  timeUp: "Se acabó el tiempo",
  repeatTimer: "Otra ronda",
  delete: "Eliminar",
  deleteTask: (taskTitle) => `Eliminar: ${taskTitle}`,
  reorderTask: (taskTitle) => `Reordenar: ${taskTitle}`,
};
