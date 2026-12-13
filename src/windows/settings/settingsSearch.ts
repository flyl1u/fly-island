import type { SettingsCategory } from "./categories";

/** One thing the settings search can find: a page, or a setting row on a page. */
export type SettingsSearchEntry = {
  id: string;
  kind: "page" | "group" | "row";
  category: SettingsCategory;
  title: string;
  /** The card the row sits in, shown as context under the title. */
  group?: string;
  /** Stable destinations for rows whose labels repeat or change with runtime state. */
  anchor?: string;
  rowAnchor?: string;
  keywords?: readonly string[];
};

/** Case- and width-insensitive text, with runs of whitespace collapsed. */
export function normalizeSearchText(text: string) {
  return text.normalize("NFKC").toLocaleLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * How well a title answers the query; 0 means it does not. Every word of the query has to
 * appear. Exact, prefix and word-start matches rank above a match inside a word, so typing
 * "font" first offers "Font" rather than "Font size hint".
 */
export function matchSettingsQuery(title: string, query: string): number {
  const normalizedTitle = normalizeSearchText(title);
  const words = normalizeSearchText(query).split(" ").filter(Boolean);
  if (!normalizedTitle || words.length === 0) return 0;

  let score = 0;
  for (const word of words) {
    const index = normalizedTitle.indexOf(word);
    if (index < 0) return 0;
    if (normalizedTitle === word) score += 100;
    else if (index === 0) score += 60;
    else if (/[\s·/、_—-]/.test(normalizedTitle[index - 1])) score += 40;
    else score += 20;
  }
  return score;
}

/**
 * The entries that answer the query, best first. Pages win ties so a page name is always one
 * step away, and shorter titles come first because they are usually the setting itself.
 */
export function searchSettings(
  entries: readonly SettingsSearchEntry[],
  query: string,
  limit = 40,
): SettingsSearchEntry[] {
  const matches: { entry: SettingsSearchEntry; score: number }[] = [];
  for (const entry of entries) {
    const direct = matchSettingsQuery(entry.title, query);
    const alias = Math.max(0, ...(entry.keywords ?? []).map((label) => matchSettingsQuery(label, query)));
    const context = entry.anchor ? matchSettingsQuery([entry.title, entry.group, ...(entry.keywords ?? [])].filter(Boolean).join(" "), query) : 0;
    // A real row title is more relevant than a permission/hint/option with the same word.
    // In particular "quota" should select a quota switch before a quota permission tag.
    const score = direct ? 1000 + direct : alias * 0.8 || context * 0.5;
    const kindBonus = entry.kind === "page" ? 5 : entry.kind === "group" ? 2 : 0;
    if (score > 0) matches.push({ entry, score: score + kindBonus });
  }
  matches.sort((a, b) =>
    b.score - a.score ||
    a.entry.title.length - b.entry.title.length ||
    a.entry.title.localeCompare(b.entry.title));
  return matches.slice(0, limit).map((match) => match.entry);
}
