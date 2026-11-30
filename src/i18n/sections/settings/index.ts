import type { SettingsFileShelfText } from "./fileShelf";
import type { SettingsModulesText } from "./modules";
import type { SettingsMessageSourcesText } from "./messageSources";
import type { SettingsResetAppearanceText } from "./resetAppearance";
import type { SettingsCategoriesText } from "./categories";
import type { SettingsPluginsText } from "./plugins";
import type { SettingsBehaviorText } from "./behavior";
import type { SettingsKeepVisibleText } from "./keepVisible";
import type { SettingsTranslationText } from "./translation";
import type { SettingsPositionText } from "./position";
import type { SettingsExpandText } from "./expand";
import type { SettingsLyricsText } from "./lyrics";
import type { SettingsMusicSourcesText } from "./musicSources";
import type { SettingsShortcutsText } from "./shortcuts";
import type { SettingsProjectText } from "./project";
import type { SettingsLanguageText } from "./language";
import type { SettingsAppearanceText } from "./appearance";
import type { SettingsLayoutText } from "./layout";
import type { SettingsTodoText } from "./todo";
import type { SettingsAgentText } from "./agent";
import type { SettingsClipboardText } from "./clipboard";
import type { SettingsColorsText } from "./colors";
import type { SettingsAppearancePresetsText } from "./appearancePresets";
import type { SettingsSaveText } from "./save";
import type { SettingsSoundsText } from "./sounds";
import type { SettingsDiagnosticsText } from "./diagnostics";
import type { SettingsConfigTransferText } from "./configTransfer";
import * as fileShelf from "./fileShelf.ts";
import * as modules from "./modules.ts";
import * as messageSources from "./messageSources.ts";
import * as resetAppearance from "./resetAppearance.ts";
import * as categories from "./categories.ts";
import * as plugins from "./plugins.ts";
import * as behavior from "./behavior.ts";
import * as keepVisible from "./keepVisible.ts";
import * as translation from "./translation.ts";
import * as position from "./position.ts";
import * as expand from "./expand.ts";
import * as lyrics from "./lyrics.ts";
import * as musicSources from "./musicSources.ts";
import * as shortcuts from "./shortcuts.ts";
import * as project from "./project.ts";
import * as language from "./language.ts";
import * as appearance from "./appearance.ts";
import * as layout from "./layout.ts";
import * as todo from "./todo.ts";
import * as agent from "./agent.ts";
import * as clipboard from "./clipboard.ts";
import * as colors from "./colors.ts";
import * as appearancePresets from "./appearancePresets.ts";
import * as save from "./save.ts";
import * as sounds from "./sounds.ts";
import * as diagnostics from "./diagnostics.ts";
import * as configTransfer from "./configTransfer.ts";

export type SettingsText = {
  configTransfer: SettingsConfigTransferText;
  fileShelf: SettingsFileShelfText;
  messageSources: SettingsMessageSourcesText;

  modules: SettingsModulesText;
  title: string;
  resetAppearance: SettingsResetAppearanceText;

  categories: SettingsCategoriesText;
  plugins: SettingsPluginsText;

  behavior: SettingsBehaviorText;
  keepVisible: SettingsKeepVisibleText;

  translation: SettingsTranslationText;

  position: SettingsPositionText;

  expand: SettingsExpandText;

  lyrics: SettingsLyricsText;

  musicSources: SettingsMusicSourcesText;

  shortcuts: SettingsShortcutsText;


  project: SettingsProjectText;

  language: SettingsLanguageText;

  appearance: SettingsAppearanceText;

  layout: SettingsLayoutText;

  todo: SettingsTodoText;

  agent: SettingsAgentText;

  clipboard: SettingsClipboardText;

  colors: SettingsColorsText;
  appearancePresets: SettingsAppearancePresetsText;


  save: SettingsSaveText;
  sounds: SettingsSoundsText;
  diagnostics: SettingsDiagnosticsText;
};

export const zhCN: SettingsText = {
  configTransfer: configTransfer.zhCN,
  fileShelf: fileShelf.zhCN,
  messageSources: messageSources.zhCN,

  modules: modules.zhCN,
  title: "设置",
  resetAppearance: resetAppearance.zhCN,

  categories: categories.zhCN,
  plugins: plugins.zhCN,

  behavior: behavior.zhCN,
  keepVisible: keepVisible.zhCN,

  translation: translation.zhCN,

  position: position.zhCN,

  expand: expand.zhCN,

  lyrics: lyrics.zhCN,
  musicSources: musicSources.zhCN,

  shortcuts: shortcuts.zhCN,


  project: project.zhCN,

  language: language.zhCN,

  appearance: appearance.zhCN,

  layout: layout.zhCN,

  todo: todo.zhCN,

  agent: agent.zhCN,

  clipboard: clipboard.zhCN,

  colors: colors.zhCN,
  appearancePresets: appearancePresets.zhCN,


  save: save.zhCN,
  sounds: sounds.zhCN,
  diagnostics: diagnostics.zhCN,
};

export const en: SettingsText = {
  configTransfer: configTransfer.en,
  fileShelf: fileShelf.en,
  messageSources: messageSources.en,

  modules: modules.en,
  title: "Settings",
  resetAppearance: resetAppearance.en,

  categories: categories.en,
  plugins: plugins.en,

  behavior: behavior.en,
  keepVisible: keepVisible.en,

  translation: translation.en,

  position: position.en,

  expand: expand.en,

  lyrics: lyrics.en,
  musicSources: musicSources.en,

  shortcuts: shortcuts.en,


  project: project.en,

  language: language.en,

  appearance: appearance.en,

  layout: layout.en,

  todo: todo.en,

  agent: agent.en,

  clipboard: clipboard.en,

  colors: colors.en,
  appearancePresets: appearancePresets.en,


  save: save.en,
  sounds: sounds.en,
  diagnostics: diagnostics.en,
};

export const es: SettingsText = {
  configTransfer: configTransfer.es,
  fileShelf: fileShelf.es,
  messageSources: messageSources.es,

  modules: modules.es,
  title: "Ajustes",
  resetAppearance: resetAppearance.es,

  categories: categories.es,
  plugins: plugins.es,

  behavior: behavior.es,
  keepVisible: keepVisible.es,

  translation: translation.es,

  position: position.es,

  expand: expand.es,

  lyrics: lyrics.es,
  musicSources: musicSources.es,

  shortcuts: shortcuts.es,


  project: project.es,

  language: language.es,

  appearance: appearance.es,

  layout: layout.es,

  todo: todo.es,

  agent: agent.es,

  clipboard: clipboard.es,

  colors: colors.es,
  appearancePresets: appearancePresets.es,


  save: save.es,
  sounds: sounds.es,
  diagnostics: diagnostics.es,
};
