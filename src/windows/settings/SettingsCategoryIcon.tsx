import aboutIcon from "../../assets/settings/about.svg";
import agentConnectIcon from "../../assets/settings/agent-connect.svg";
import agentsIcon from "../../assets/settings/agents.svg";
import appearanceIcon from "../../assets/settings/appearance.svg";
import authorIcon from "../../assets/settings/author.svg";
import clipboardIcon from "../../assets/settings/clipboard.svg";
import generalIcon from "../../assets/settings/general.svg";
import messagesIcon from "../../assets/settings/messages.svg";
import musicIcon from "../../assets/settings/music.svg";
import pluginsIcon from "../../assets/settings/plugins.svg";
import todosIcon from "../../assets/settings/todos.svg";
import translationIcon from "../../assets/settings/translation.svg";
import syncIcon from "../../assets/settings/sync.svg";
import { PluginIcon } from "../../features/plugins/PluginIcon";
import type { PluginPanelIcon } from "../../features/plugins/panelTypes";

// Full-colour tiles for the fixed pages, drawn in the same style as the plugins' app icons
// (assets/plugins): a rounded square in the page's colour with a white mark. A plugin's own page
// uses that plugin's app icon.
const ICONS = {
  general: generalIcon,
  appearance: appearanceIcon,
  todos: todosIcon,
  music: musicIcon,
  translation: translationIcon,
  sync: syncIcon,
  clipboard: clipboardIcon,
  messages: messagesIcon,
  agents: agentsIcon,
  agentConnect: agentConnectIcon,
  plugins: pluginsIcon,
  about: aboutIcon,
  author: authorIcon,
} as const;

export type SettingsIconName = keyof typeof ICONS;

export function hasSettingsIcon(name: string): name is SettingsIconName {
  return Object.prototype.hasOwnProperty.call(ICONS, name);
}

export function SettingsCategoryIcon({ name, plugin, size = 18 }: {
  name?: SettingsIconName;
  /** A plugin's page: its id and, outside the catalog, the panel icon its manifest names. */
  plugin?: { id: string; panelIcon?: PluginPanelIcon };
  size?: number;
}) {
  if (plugin || !name) {
    return <PluginIcon id={plugin?.id ?? ""} panelIcon={plugin?.panelIcon} size={size} className="settings-category-icon" />;
  }
  return <img className="settings-category-icon" src={ICONS[name]} alt="" aria-hidden="true" width={size} height={size} draggable={false} />;
}
