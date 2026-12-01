const LEGACY_DIRECTIONS = [
  "auto", "zh-en", "en-zh", "es-en", "en-es", "ja-en", "en-ja", "ko-en", "en-ko",
] as const;

// Keep in sync with the native allowlist in translation/direction.rs.
export const TRANSLATION_LANGUAGES = [
  "zh-CN", "zh-TW", "en", "ja", "ko", "es", "fr", "de", "it", "pt", "ru", "uk",
  "ar", "hi", "id", "vi", "th", "tr", "nl", "pl", "ms", "sv", "cs", "fa", "he",
] as const;
export type LanguageChoice = "auto" | (typeof TRANSLATION_LANGUAGES)[number];
export type Direction = (typeof LEGACY_DIRECTIONS)[number] | `${LanguageChoice}/${LanguageChoice}`;

export function isDirection(value: unknown): value is Direction {
  if (LEGACY_DIRECTIONS.some((direction) => direction === value)) return true;
  if (typeof value !== "string") return false;
  const parts = value.split("/");
  return parts.length === 2 && parts.every((part) => part === "auto" || TRANSLATION_LANGUAGES.some((code) => code === part));
}

export function directionChoices(direction: Direction): [LanguageChoice, LanguageChoice] {
  if (direction === "auto") return ["auto", "auto"];
  if (direction === "zh-en") return ["zh-CN", "en"];
  if (direction === "en-zh") return ["en", "zh-CN"];
  return direction.split(direction.includes("/") ? "/" : "-") as [LanguageChoice, LanguageChoice];
}

export function makeDirection(source: LanguageChoice, target: LanguageChoice): Direction {
  return source === "auto" && target === "auto" ? "auto" : `${source}/${target}`;
}
