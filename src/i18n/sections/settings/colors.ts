export type SettingsColorsText = {
  title: string;
  taskText: string;
  pulse: string;
  islandBackground: string;
  /** The text on the expanded pages, and its reset to following the background. */
  pageText: string;
  pageTextAuto: string;
  copyHex: string;
  copiedHex: string;
  eyedropper: string;
  resetDefault: string;
  restore: string;
  presets: string;
  savePreset: string;
  applyPreset: string;
  deletePreset: string;
  confirmDeletePreset: string;
  paletteLabel: (background: string, task: string, pulse: string, page?: string) => string;
};

export const zhCN: SettingsColorsText = {
  title: "颜色",
  taskText: "收起时的文字",
  pulse: "状态灯",
  islandBackground: "岛屿背景",
  pageText: "展开后的文字",
  pageTextAuto: "跟随背景",
  copyHex: "复制色值",
  copiedHex: "已复制色值",
  eyedropper: "吸取屏幕颜色",
  resetDefault: "默认",
  restore: "恢复上一版颜色",
  presets: "预设",
  savePreset: "保存当前颜色为预设",
  applyPreset: "应用颜色预设",
  deletePreset: "删除颜色预设",
  confirmDeletePreset: "再点一次删除",
  paletteLabel: (background, task, pulse, page) => `背景 ${background}，收起时的文字 ${task}，状态灯 ${pulse}${page === undefined ? "" : `，展开后的文字 ${page || "跟随背景"}`}`,
};

export const en: SettingsColorsText = {
  title: "Colors",
  taskText: "Collapsed text",
  pulse: "Status light",
  islandBackground: "Island background",
  pageText: "Open page text",
  pageTextAuto: "Follow background",
  copyHex: "Copy hex color",
  copiedHex: "Hex color copied",
  eyedropper: "Pick color from screen",
  resetDefault: "Default",
  restore: "Restore previous colors",
  presets: "Presets",
  savePreset: "Save current colors as a preset",
  applyPreset: "Apply color preset",
  deletePreset: "Delete color preset",
  confirmDeletePreset: "Click again to delete",
  paletteLabel: (background, task, pulse, page) => `background ${background}, collapsed text ${task}, status light ${pulse}${page === undefined ? "" : `, open page text ${page || "Follow background"}`}`,
};
