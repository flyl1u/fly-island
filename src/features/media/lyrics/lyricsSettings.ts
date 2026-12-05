import { getColorSetting } from "../../../utils/color.ts";

/** The lyrics settings kept with the island's settings (Settings → Music). */
export type LyricsSettingValues = {
  lyricsFolder: string;
  lyricsOnline: boolean;
  lyricsChinese: boolean;
  lyricWordFill: boolean;
  /** Optional custom hex colors; "" falls back to the island's theme/text colors. */
  lyricTextColor: string;
  lyricFilledColor: string;
  lyricUnfilledColor: string;
  lyricMarquee: boolean;
  collapsedAdditionalLyrics: boolean;
  lyricsAppleMusic: boolean;
  lyricsLxEnabled: boolean;
  lyricsLxPort: number;
  lyricsOffsetMs: number;
};

/**
 * No folder, no offset; lyrics are looked up online, Kugou and NetEase included, unless the user
 * turns that off (on by default since 2026-11-10: lyrics are what makes the music page).
 * Apple's own lyrics stay off until the user gives a media-user-token.
 */
export const DEFAULT_LYRICS_SETTINGS: LyricsSettingValues = {
  lyricsFolder: "",
  lyricsOnline: true,
  lyricsChinese: true,
  lyricWordFill: false,
  lyricTextColor: "",
  lyricFilledColor: "",
  lyricUnfilledColor: "",
  lyricMarquee: false,
  collapsedAdditionalLyrics: false,
  lyricsAppleMusic: false,
  lyricsLxEnabled: false,
  lyricsLxPort: 23330,
  lyricsOffsetMs: 0,
};

/**
 * Saved lyrics settings: whether lyrics are looked up online, and the Chinese sources with them.
 * The folder of .lrc files and the global offset are no longer settings, so they load as the
 * default (no folder, no offset); each song still keeps its own offset (songOffsets.ts).
 */
export function normalizeLyricsSettings(saved: Partial<Record<keyof LyricsSettingValues, unknown>> | null | undefined): LyricsSettingValues {
  return {
    ...DEFAULT_LYRICS_SETTINGS,
    lyricsOnline: saved?.lyricsOnline !== false,
    lyricsChinese: saved?.lyricsChinese !== false,
    lyricWordFill: saved?.lyricWordFill === true,
    lyricTextColor: getColorSetting(saved?.lyricTextColor, ""),
    lyricFilledColor: getColorSetting(saved?.lyricFilledColor, ""),
    lyricUnfilledColor: getColorSetting(saved?.lyricUnfilledColor, ""),
    lyricMarquee: saved?.lyricMarquee === true,
    collapsedAdditionalLyrics: saved?.collapsedAdditionalLyrics === true,
    lyricsAppleMusic: saved?.lyricsAppleMusic === true,
    lyricsLxEnabled: saved?.lyricsLxEnabled === true,
    lyricsLxPort: typeof saved?.lyricsLxPort === "number" && Number.isFinite(saved.lyricsLxPort)
      && saved.lyricsLxPort >= 1 && saved.lyricsLxPort <= 65535 ? Math.round(saved.lyricsLxPort) : 23330,
  };
}
