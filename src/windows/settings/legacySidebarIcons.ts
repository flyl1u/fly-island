import {
  BatteryMedium, ClipboardList, Clock3, CloudSun, Info, Languages, ListTodo, MessageCircle,
  MessagesSquare, Music, Palette, Plug, Puzzle, ScanLine, SlidersHorizontal, type LucideIcon,
} from "lucide-react";
import { NotebookBatteryIcon } from "../../features/battery/NotebookBatteryIcon";
import type { SettingsCategory, StaticSettingsCategory } from "./categories";

/**
 * Monochrome line icons for every fixed settings page when the classic sidebar icon option is on.
 * Typing against StaticSettingsCategory guarantees any new fixed page gets an explicit icon here.
 * Plugin-backed static pages share the same line icons as features/plugins/pluginLineIcons.ts.
 */
export const LEGACY_SIDEBAR_ICONS: Readonly<Record<StaticSettingsCategory, LucideIcon>> = {
  general: SlidersHorizontal,
  appearance: Palette,
  todos: ListTodo,
  music: Music,
  devices: BatteryMedium,
  translation: Languages,
  clipboard: ClipboardList,
  messages: MessageCircle,
  clockWeather: CloudSun,
  centeredClock: Clock3,
  screenshot: ScanLine,
  battery: NotebookBatteryIcon,
  agents: MessagesSquare,
  agentConnect: Plug,
  plugins: Puzzle,
  about: Info,
};

export function legacySidebarIcon(category: SettingsCategory): LucideIcon {
  return Object.prototype.hasOwnProperty.call(LEGACY_SIDEBAR_ICONS, category)
    ? LEGACY_SIDEBAR_ICONS[category as StaticSettingsCategory]
    : Puzzle;
}
