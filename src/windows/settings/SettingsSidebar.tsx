import { useEffect, useRef, type ReactNode } from "react";
import {
  ArrowUpRight, ClipboardList, Info, Languages, ListTodo, MessageCircle, MessagesSquare, Music,
  Palette, Plug, Puzzle, SlidersHorizontal, UserRound, type LucideIcon,
} from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { PROJECT_AUTHOR_URL } from "../../features/updater/projectLinks";
import { useCommunityInvite } from "../../features/updater/useCommunityInvite";
import { standalonePages } from "../../features/plugins/placement.ts";
import { pluginLineIcon } from "../../features/plugins/pluginLineIcons";
import { usePlacedPlugins } from "../../features/plugins/usePlacedPlugins";
import { useTranslation } from "../../i18n";
import { settingsGroups, type SettingsCategory, type StaticSettingsCategory } from "./categories";
import { hasSettingsIcon, SettingsCategoryIcon } from "./SettingsCategoryIcon";
import { useLegacySettingsUi } from "./legacyUi";
import { useCategoryTitle } from "./useCategoryTitle";
import "./SettingsSidebar.css";

/** 旧版侧栏的线性图标（3.4.4 及更早）：固定页面一套，插件页用自己的线性图标。 */
const LEGACY_ICONS: Record<
  Exclude<StaticSettingsCategory, "devices" | "clockWeather" | "battery" | "centeredClock" | "screenshot">,
  LucideIcon
> & Partial<Record<SettingsCategory, LucideIcon>> = {
  general: SlidersHorizontal,
  appearance: Palette,
  messages: MessageCircle,
  todos: ListTodo,
  music: Music,
  clipboard: ClipboardList,
  translation: Languages,
  agents: MessagesSquare,
  agentConnect: Plug,
  plugins: Puzzle,
  about: Info,
};

/**
 * The settings page list: icon and name per page, the groups set apart by a gap rather than
 * headings. Plugins and About follow the AI Agent pages, and under About is a link to the
 * author's site rather than a page.
 */
export function SettingsSidebar({
  category,
  onCategoryChange,
  searchField,
}: {
  category: SettingsCategory;
  onCategoryChange: (category: SettingsCategory) => void;
  /** The search field above the page list, when the host offers settings search. */
  searchField?: ReactNode;
}) {
  const t = useTranslation();
  const text = t.settings.categories;
  const categoryTitle = useCategoryTitle();
  const legacy = useLegacySettingsUi();
  // Plugins with a page of their own follow at the end of Features, as their catalog entry declares.
  const pluginPages = standalonePages(usePlacedPlugins());
  const groups = settingsGroups(pluginPages.map((plugin) => plugin.category as SettingsCategory));
  const listRef = useRef<HTMLDivElement>(null);
  // About keeps a red dot until the community group on it has been opened.
  const community = useCommunityInvite();
  // The list can outgrow a short window or the island; keep the open page in sight.
  useEffect(() => {
    listRef.current?.querySelector(".settings-sidebar__item--active")?.scrollIntoView({ block: "nearest" });
  }, [category]);

  const item = (entry: SettingsCategory) => {
    const plugin = pluginPages.find((item) => item.category === entry);
    const LegacyIcon = plugin ? pluginLineIcon(plugin.id, plugin.external?.manifest.panel?.icon) : LEGACY_ICONS[entry] ?? Puzzle;
    const label = categoryTitle(entry);
    const isActive = entry === category;
    return (
      <li key={entry}>
        <button
          className={`settings-sidebar__item${isActive ? " settings-sidebar__item--active" : ""}`}
          type="button"
          aria-current={isActive ? "page" : undefined}
          data-category={entry}
          onClick={() => {
            // One click on the dot clears it for good (用户要求 2026-11-18).
            if (entry === "about" && community.pending) community.markSeen();
            onCategoryChange(entry);
          }}
        >
          {legacy ? <LegacyIcon size={16} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
            : (plugin || !hasSettingsIcon(entry)
            ? <SettingsCategoryIcon plugin={{ id: plugin?.id ?? entry, panelIcon: plugin?.external?.manifest.panel?.icon }} />
            : <SettingsCategoryIcon name={entry} />)}
          <span>{label}</span>
          {entry === "about" && community.pending && <span className="settings-sidebar__dot" role="img" aria-label={t.settings.project.communityNew} />}
        </button>
      </li>
    );
  };

  return (
    <nav className={`settings-sidebar${legacy ? " settings-sidebar--legacy" : ""}`} aria-label={text.label}>
      {searchField}
      <div className="settings-sidebar__list" ref={listRef}>
        {groups.map((group) => (
          <section
            className="settings-sidebar__group"
            key={group.label ?? group.categories.join()}
            aria-label={group.label ? text.groups[group.label] : undefined}
          >
            <ul>
              {group.categories.map(item)}
              {group.label === null && (
                // 不是设置页：点一下直接用系统浏览器打开作者的网站。
                <li>
                  <a className="settings-sidebar__item settings-sidebar__item--link" href={PROJECT_AUTHOR_URL} target="_blank" rel="noreferrer"
                    onClick={(event) => {
                      if (!isTauri()) return;
                      event.preventDefault();
                      void openUrl(PROJECT_AUTHOR_URL).catch((error) => console.error("Failed to open the author's site", error));
                    }}>
                    {legacy
                      ? <UserRound size={16} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
                      : <SettingsCategoryIcon name="author" />}
                    <span>{t.settings.project.author}</span>
                    <ArrowUpRight className="settings-sidebar__external" size={13} strokeWidth={1.5} absoluteStrokeWidth aria-hidden="true" />
                  </a>
                </li>
              )}
            </ul>
          </section>
        ))}
      </div>
    </nav>
  );
}
