/** How a link's tile picture is produced. */
export type QuickLinkIconSource = "letter" | "upload";

/** What a "letter" tile writes: the name's first character, or the whole name, wrapped. */
export type QuickLinkLetterMode = "initial" | "full";

export type QuickLinkIcon = {
  source: QuickLinkIconSource;
  /** `full` / `initial` for a letter tile, or an uploaded image data URL. */
  value?: string;
  /** Uploaded picture scale against its default 1:1 centre crop; 1 (omitted) fills the tile. */
  zoom?: number;
  /** Uploaded picture crop shift along X, -1..1 of the available overflow (0 centred). */
  offsetX?: number;
  /** Uploaded picture crop shift along Y, -1..1 of the available overflow (0 centred). */
  offsetY?: number;
};

/** One link on the quick-links page and in its settings. */
export type QuickLink = {
  id: string;
  name: string;
  /** An http(s) URL, normalized by quickLinks.ts before it is stored. */
  url: string;
  /** Optional short note shown when editing. */
  description?: string;
  /** Optional tile picture; missing reads as a letter tile. */
  icon?: QuickLinkIcon;
  /** Tile background as #rrggbb or the literal "transparent"; missing uses a generated tint. */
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
