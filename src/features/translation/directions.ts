export const TRANSLATION_DIRECTIONS = [
  "auto", "zh-en", "en-zh", "es-en", "en-es", "ja-en", "en-ja", "ko-en", "en-ko",
] as const;

export type Direction = (typeof TRANSLATION_DIRECTIONS)[number];

export function isDirection(value: unknown): value is Direction {
  return TRANSLATION_DIRECTIONS.some((direction) => direction === value);
}
