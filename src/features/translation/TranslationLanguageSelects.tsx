import { ArrowRight } from "lucide-react";
import { useTranslation } from "../../i18n";
import { directionChoices, makeDirection, TRANSLATION_LANGUAGES, type Direction, type LanguageChoice } from "./directions";
import "./TranslationLanguageSelects.css";

export function TranslationLanguageSelects({ direction, disabled, onChange }: {
  direction: Direction;
  disabled: boolean;
  onChange: (direction: Direction) => void;
}) {
  const { localeTag, translator } = useTranslation();
  const [source, target] = directionChoices(direction);
  const names = new Intl.DisplayNames(localeTag, { type: "language" });
  const options = TRANSLATION_LANGUAGES.map((code) => {
    const displayCode = code === "zh-CN" ? "zh-Hans" : code === "zh-TW" ? "zh-Hant" : code;
    return <option key={code} value={code}>{names.of(displayCode)}</option>;
  });

  return (
    <div className="translation-language-selects" role="group" aria-label={translator.direction}>
      <select aria-label={translator.sourceLanguage} value={source} disabled={disabled}
        onChange={(event) => onChange(makeDirection(event.target.value as LanguageChoice, target))}>
        <option value="auto">{translator.auto}</option>
        {options}
      </select>
      <ArrowRight size={14} aria-hidden="true" />
      <select aria-label={translator.targetLanguage} value={target} disabled={disabled}
        onChange={(event) => onChange(makeDirection(source, event.target.value as LanguageChoice))}>
        <option value="auto">{translator.bilingual}</option>
        {options}
      </select>
    </div>
  );
}
