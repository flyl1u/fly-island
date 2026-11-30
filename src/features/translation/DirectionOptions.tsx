import type { TranslatorText } from "../../i18n/sections/translator";
import type { Direction } from "./storage";

const LABELS: Record<Direction, (t: TranslatorText) => string> = {
  auto: (t) => t.auto,
  "es-en": (t) => t.esEn,
  "en-es": (t) => t.enEs,
  "zh-en": (t) => t.zhEn,
  "en-zh": (t) => t.enZh,
};

/** Every direction the translation selects offer, Spanish first and Chinese kept. */
export function DirectionOptions({ t }: { t: TranslatorText }) {
  return (Object.keys(LABELS) as Direction[]).map((direction) => (
    <option key={direction} value={direction}>{LABELS[direction](t)}</option>
  ));
}
