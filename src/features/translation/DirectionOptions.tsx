import { useTranslation } from "../../i18n";
import { TRANSLATION_DIRECTIONS, type Direction } from "./directions";

export function DirectionOptions() {
  const { localeTag, translator } = useTranslation();
  const names = new Intl.DisplayNames(localeTag, { type: "language" });
  const display = (direction: Direction) => {
    if (direction === "auto") return translator.auto;
    if (direction === "zh-en") return translator.zhEn;
    if (direction === "en-zh") return translator.enZh;
    const [source, target] = direction.split("-");
    return `${names.of(source)} → ${names.of(target)}`;
  };
  return <>{TRANSLATION_DIRECTIONS.map((direction) => (
    <option key={direction} value={direction}>{display(direction)}</option>
  ))}</>;
}
