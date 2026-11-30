export type SettingsShortcutsText = {
  globalHint: string;
  openTranslation: string;
  translationShortcutEnabled: string;
  taken: (shortcut: string, owner: string) => string;
  /** Windows refused the keys; `kept` is the shortcut still in use, when there is one. */
  registerFailed: (shortcut: string, kept?: string) => string;
  reset: (shortcut: string) => string;
  /** Another program's global hotkey took the keys while recording. */
  takenElsewhere: string;
  music: { playPause: string; previous: string; next: string };
  approval: string;
  clear: string;
  unassigned: string;
};

export const zhCN: SettingsShortcutsText = {
  music: { playPause: "播放 / 暂停", previous: "上一首", next: "下一首" },
  approval: "Agent 审批",
  clear: "清除快捷键",
  unassigned: "未设置",
  globalHint: "在任何程序里都能按。点击按钮后按下新的组合键，按 Esc 取消。",
  openTranslation: "打开快捷翻译",
  translationShortcutEnabled: "启用翻译快捷键",
  taken: (shortcut, owner) => `${shortcut} 已被「${owner}」使用，请换一个。`,
  registerFailed: (shortcut, kept) =>
    `${shortcut} 没能设为全局快捷键，可能已被其他程序占用，请换一个。${kept ? `现在仍是 ${kept}。` : ""}`,
  reset: (shortcut) => `恢复默认（${shortcut}）`,
  takenElsewhere: "这个组合已被其他程序占用（按下后切到了别的窗口，例如网易云音乐、QQ 的快捷键），没有录上，请换一个组合。",
};

export const en: SettingsShortcutsText = {
  music: { playPause: "Play / pause", previous: "Previous track", next: "Next track" },
  approval: "Agent approval",
  clear: "Clear shortcut",
  unassigned: "Not set",
  globalHint: "These work in any program. Click a button, then press a new key combination; Esc cancels.",
  openTranslation: "Open quick translation",
  translationShortcutEnabled: "Enable translation shortcut",
  taken: (shortcut, owner) => `${shortcut} is already used by "${owner}". Choose another.`,
  registerFailed: (shortcut, kept) =>
    `${shortcut} could not be set as a global shortcut; another program may be using it. Choose another.${kept ? ` Still using ${kept}.` : ""}`,
  reset: (shortcut) => `Reset to default (${shortcut})`,
  takenElsewhere: "That combination belongs to another program (pressing it switched to another window, such as a music player or chat app), so it was not recorded. Choose another.",
};

export const es: SettingsShortcutsText = {
  music: { playPause: "Reproducir / pausar", previous: "Canción anterior", next: "Canción siguiente" },
  approval: "Aprobación del agente",
  clear: "Quitar atajo",
  unassigned: "Sin asignar",
  globalHint: "Funcionan en cualquier programa. Tocá un botón y presioná una combinación nueva. Esc cancela.",
  openTranslation: "Abrir traducción rápida",
  translationShortcutEnabled: "Activar el atajo de traducción",
  taken: (shortcut, owner) => `${shortcut} ya lo usa "${owner}". Elegí otro.`,
  registerFailed: (shortcut, kept) =>
    `${shortcut} no se pudo asignar como atajo global. Puede que otro programa lo esté usando. Elegí otro.${kept ? ` Se sigue usando ${kept}.` : ""}`,
  reset: (shortcut) => `Volver al predeterminado (${shortcut})`,
  takenElsewhere: "Esa combinación es de otro programa (al presionarla se pasó a otra ventana, como un reproductor de música o un chat), así que no se guardó. Elegí otra.",
};
