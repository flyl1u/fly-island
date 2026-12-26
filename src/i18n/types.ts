import type { CommonText } from "./sections/common";
import type { MessagesText } from "./sections/messages";
import type { QqText } from "./sections/qq";
import type { WechatText } from "./sections/wechat";
import type { MailText } from "./sections/mail";
import type { TranslatorText } from "./sections/translator";
import type { IslandText } from "./sections/island";
import type { BatteryText } from "./sections/battery";
import type { AgentText } from "./sections/agent";
import type { NotebookText } from "./sections/notebook";
import type { ArchiveText } from "./sections/archive";
import type { MusicText } from "./sections/music";
import type { TodoText } from "./sections/todo";
import type { ClipboardText } from "./sections/clipboard";
import type { FileShelfText } from "./sections/fileShelf";
import type { DeviceBatteryText } from "./sections/deviceBattery";
import type { ExternalStorageText } from "./sections/externalStorage";
import type { DiskManagementText } from "./sections/diskManagement";
import type { EyeCareText } from "./sections/eyeCare";
import type { OffWorkCountdownText } from "./sections/offWorkCountdown";
import type { QuickLinksText } from "./sections/quickLinks";
import type { ForecastText } from "./sections/forecast";
import type { WorldClockText } from "./sections/worldClock";
import type { PluginPanelText } from "./sections/pluginPanel";
import type { SettingsText } from "./sections/settings/index";
import type { ScreenshotText } from "./sections/screenshot";

export type LocaleCode = "zh-CN" | "en" | "es" | "ja" | "ko";

export type Translations = {
  /** Native language name shown in the locale picker. */
  localeLabel: string;
  /** BCP-47 tag handed to Intl for dates and numbers. */
  localeTag: string;

  common: CommonText;
  messages: MessagesText;
  qq: QqText;
  wechat: WechatText;
  mail: MailText;
  translator: TranslatorText;

  island: IslandText;
  battery: BatteryText;

  agent: AgentText;

  notebook: NotebookText;

  archive: ArchiveText;

  music: MusicText;

  todo: TodoText;

  clipboard: ClipboardText;

  fileShelf: FileShelfText;

  /** A plugin's own page in the island. */
  pluginPanel: PluginPanelText;

  eyeCare: EyeCareText;
  deviceBattery: DeviceBatteryText;
  /** The weather page: now, what to wear and the next two weeks. */
  forecast: ForecastText;
  /** The world clock page, collapsed dual clock and settings. */
  worldClock: WorldClockText;
  externalStorage: ExternalStorageText;
  diskManagement: DiskManagementText;
  /** The off-work countdown plugin's panel, collapsed readout and settings. */
  offWorkCountdown: OffWorkCountdownText;
  /** The quick-links plugin's page and settings. */
  quickLinks: QuickLinksText;

  /** 截图覆盖层：工具、属性面板与出错提示。 */
  screenshot: ScreenshotText;

  settings: SettingsText;
};
