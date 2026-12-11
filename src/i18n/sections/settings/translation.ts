export type SettingsTranslationText = {
  serviceTitle: string;
  showInBar: string;
  showInBarDescription: (shortcut: string) => string;
  barRequired: string;
};

export const zhCN: SettingsTranslationText = {
  serviceTitle: "翻译服务",
  showInBar: "在图标栏显示翻译按钮",
  showInBarDescription: (shortcut) => `关闭后用快捷键 ${shortcut} 打开翻译。`,
  barRequired: "翻译快捷键未开启，按钮会一直显示",
};

export const en: SettingsTranslationText = {
  serviceTitle: "Translation service",
  showInBar: "Show translation button in the icon bar",
  showInBarDescription: (shortcut) => `When off, open translation with ${shortcut}.`,
  barRequired: "The translation shortcut is not enabled. The button stays visible.",
};
