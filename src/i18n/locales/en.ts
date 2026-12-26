import { en as deviceBattery } from "../sections/deviceBattery.ts";
import * as externalStorage from "../sections/externalStorage.ts";
import * as diskManagement from "../sections/diskManagement.ts";
import type { Translations } from "../types";
import * as common from "../sections/common.ts";
import * as messages from "../sections/messages.ts";
import * as qq from "../sections/qq.ts";
import * as wechat from "../sections/wechat.ts";
import * as mail from "../sections/mail.ts";
import * as translator from "../sections/translator.ts";
import * as island from "../sections/island.ts";
import * as battery from "../sections/battery.ts";
import * as agent from "../sections/agent.ts";
import * as notebook from "../sections/notebook.ts";
import * as archive from "../sections/archive.ts";
import * as music from "../sections/music.ts";
import * as todo from "../sections/todo.ts";
import * as clipboard from "../sections/clipboard.ts";
import * as fileShelf from "../sections/fileShelf.ts";
import * as eyeCare from "../sections/eyeCare.ts";
import * as offWorkCountdown from "../sections/offWorkCountdown.ts";
import * as quickLinks from "../sections/quickLinks.ts";
import * as forecast from "../sections/forecast.ts";
import * as worldClock from "../sections/worldClock.ts";
import * as pluginPanel from "../sections/pluginPanel.ts";
import * as screenshot from "../sections/screenshot.ts";
import * as settings from "../sections/settings/index.ts";

const en: Translations = {
  localeLabel: "English",
  localeTag: "en",

  common: common.en,
  messages: messages.en,
  qq: qq.en,
  wechat: wechat.en,
  mail: mail.en,
  translator: translator.en,

  island: island.en,
  battery: battery.en,

  agent: agent.en,

  notebook: notebook.en,

  archive: archive.en,

  music: music.en,

  todo: todo.en,

  clipboard: clipboard.en,

  fileShelf: fileShelf.en,

  pluginPanel: pluginPanel.en,
  eyeCare: eyeCare.en,
  deviceBattery,
  forecast: forecast.en,
  worldClock: worldClock.en,
  externalStorage: externalStorage.en,
  diskManagement: diskManagement.en,
  quickLinks: quickLinks.en,
  offWorkCountdown: offWorkCountdown.en,

  screenshot: screenshot.en,

  settings: settings.en,
};

export default en;
