import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { LocaleCode, Translations } from "./types";
import zhCN from "./locales/zh-CN.ts";
import en from "./locales/en.ts";
import es from "./locales/es.ts";

export type { LocaleCode, Translations };

export const LOCALE_STORAGE_KEY = "fly-island-locale";
/** Set once a profile saved before Spanish existed has been moved to it on a Spanish system. */
const SPANISH_SWITCH_KEY = "fly-island-locale-es-v1";

export const TRANSLATIONS: Record<LocaleCode, Translations> = {
  "zh-CN": zhCN,
  en,
  es,
};

export const LOCALE_CODES = Object.keys(TRANSLATIONS) as LocaleCode[];

/** The project is Chinese-first, so an unrecognized system locale stays on zh-CN. */
export const FALLBACK_LOCALE: LocaleCode = "zh-CN";

export function isLocaleCode(value: unknown): value is LocaleCode {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(TRANSLATIONS, value)
  );
}

export function detectLocale(languages: readonly string[]): LocaleCode {
  for (const candidate of languages) {
    const normalized = candidate.toLowerCase();
    const supported = LOCALE_CODES.find((code) => code.toLowerCase() === normalized);
    if (supported) return supported;

    const base = normalized.split("-")[0];

    if (base === "zh") {
      return "zh-CN";
    }

    if (isLocaleCode(base)) {
      return base;
    }
  }

  return FALLBACK_LOCALE;
}

export function loadLocale(): LocaleCode {
  const detected = detectLocale([...(navigator.languages ?? []), navigator.language]);
  try {
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (detected === "es" && window.localStorage.getItem(SPANISH_SWITCH_KEY) === null) {
      window.localStorage.setItem(SPANISH_SWITCH_KEY, "1");
      if (stored !== "es") {
        window.localStorage.setItem(LOCALE_STORAGE_KEY, "es");
        return "es";
      }
    }
    if (isLocaleCode(stored)) return stored;
  } catch {
    // A blocked storage area must not prevent the interface from opening.
  }
  return detected;
}

export function saveLocale(locale: LocaleCode) {
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // The current session can still switch languages when storage is unavailable.
  }
}

const TranslationContext = createContext<Translations>(zhCN);
const LocaleContext = createContext<{ locale: LocaleCode; setLocale: (locale: LocaleCode) => void }>({
  locale: FALLBACK_LOCALE,
  setLocale: () => {},
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, updateLocale] = useState<LocaleCode>(loadLocale);
  const setLocale = useCallback((next: LocaleCode) => {
    if (!isLocaleCode(next)) return;
    updateLocale(next);
    saveLocale(next);
  }, []);
  const value = useMemo(() => ({ locale, setLocale }), [locale, setLocale]);

  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  useEffect(() => {
    const syncLocale = (event: StorageEvent) => {
      if (event.key === LOCALE_STORAGE_KEY || event.key === null) updateLocale(loadLocale());
    };
    window.addEventListener("storage", syncLocale);
    return () => window.removeEventListener("storage", syncLocale);
  }, []);

  return createElement(LocaleContext.Provider, { value },
    createElement(TranslationContext.Provider, { value: TRANSLATIONS[locale] }, children));
}

export function useLocale() {
  return useContext(LocaleContext);
}

export function useTranslation(locale?: LocaleCode) {
  const current = useContext(TranslationContext);
  return locale ? TRANSLATIONS[locale] : current;
}
