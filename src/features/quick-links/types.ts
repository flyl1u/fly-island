/** How a link's tile picture is produced. */
export type QuickLinkIconSource = "site" | "letter" | "glyph" | "upload";

/** What a "letter" tile writes: the name's first character, or the whole name, wrapped. */
export type QuickLinkLetterMode = "initial" | "full";

export type QuickLinkIcon = {
  source: QuickLinkIconSource;
  /** Glyph id, an uploaded image data URL, or the `site` icon's resolved high-resolution URL. */
  value?: string;
};

/** One link on the quick-links page and in its settings. */
export type QuickLink = {
  id: string;
  name: string;
  /** An http(s) URL, normalized by quickLinks.ts before it is stored. */
  url: string;
  /** Optional short note shown when editing. */
  description?: string;
  /** Optional tile picture; missing means the site's favicon with a letter fallback. */
  icon?: QuickLinkIcon;
  /** Tile background as #rrggbb or the literal "transparent"; missing uses the theme accent. */
  color?: string;
  /** Id of the tab this link lives on; missing or unknown reads as the first tab. */
  tab?: string;
};

/** One pill tab on the quick-links page, grouping its own links; up to six per user. */
export type QuickLinkTab = {
  id: string;
  /** Empty means the built-in fallback label for its position ("Common", "Group 2"...). */
  name: string;
};

/** The three built-in search engines offered above the grid. */
export type SearchEngineId = "baidu" | "bing" | "google";

/** A user-added search engine: a display name and an http(s) URL template containing %s. */
export type CustomSearchEngine = {
  id: string;
  name: string;
  /** The query placeholder %s is replaced with the encoded search phrase. */
  template: string;
};
