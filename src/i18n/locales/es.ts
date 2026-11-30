import { es as deviceBattery } from "../sections/deviceBattery.ts";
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
import * as pluginPanel from "../sections/pluginPanel.ts";
import * as screenshot from "../sections/screenshot.ts";
import * as settings from "../sections/settings/index.ts";

const es: Translations = {
  localeLabel: "Español",
  localeTag: "es-CR",

  common: common.es,
  messages: messages.es,
  qq: qq.es,
  wechat: wechat.es,
  mail: mail.es,
  translator: translator.es,

  island: island.es,
  battery: battery.es,

  agent: agent.es,

  notebook: notebook.es,

  archive: archive.es,

  music: music.es,

  todo: todo.es,

  clipboard: clipboard.es,

  fileShelf: fileShelf.es,

  pluginPanel: pluginPanel.es,
  eyeCare: eyeCare.es,
  deviceBattery,

  screenshot: screenshot.es,

  settings: settings.es,
};

export default es;
