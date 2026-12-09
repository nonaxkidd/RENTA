/* eslint-disable react-refresh/only-export-components -- I18nProvider and useI18n live together by design (SPEC §6.1). */
// Translation and formatting bound to the user's preferences
// (language, time zone, date format, time format).
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { DEFAULT_PREFERENCES } from "../preferences/defaults";
import { usePreferences } from "../preferences/PreferencesProvider";
import type { DateFormat, Language, TimeFormat } from "../preferences/types";
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatNumber,
  formatRelative,
  formatTime,
  localeFor,
  type DateFormatOptions,
  type DateInput,
  type FormatDateExtra,
  type Locale,
} from "./format";
import { checkDictionaries } from "./selfCheck";
import { translate, type TranslateVars, type TranslationKey } from "./translate";

export interface I18nContextValue {
  /** Text for `key` in the current language → English → the key itself. Interpolates {name} from `vars`. */
  t: (key: TranslationKey, vars?: TranslateVars) => string;
  lang: Language;
  locale: Locale;
  timeZone: string;
  /** Per prefs.dateFormat in the preferred time zone; `{ dateOnly: true }` for UTC-midnight calendar dates. */
  formatDate: (value: DateInput, extra?: FormatDateExtra) => string;
  /** Per prefs.timeFormat (12h/24h) in the preferred time zone. */
  formatTime: (value: DateInput) => string;
  formatDateTime: (value: DateInput) => string;
  formatNumber: (value: number | null | undefined, options?: Intl.NumberFormatOptions) => string;
  /** Philippine peso with ₱. */
  formatCurrency: (value: number | null | undefined) => string;
  /** "3 hours ago", "kahapon", … */
  formatRelative: (value: DateInput) => string;
}

function buildValue(lang: Language, region: string, timeZone: string, dateFormat: DateFormat, timeFormat: TimeFormat): I18nContextValue {
  const locale = localeFor(lang, region);
  const options: DateFormatOptions = { locale, timeZone, dateFormat, timeFormat };
  return {
    t: (key, vars) => translate(key, vars, lang),
    lang,
    locale,
    timeZone,
    formatDate: (value, extra) => formatDate(value, options, extra),
    formatTime: (value) => formatTime(value, options),
    formatDateTime: (value) => formatDateTime(value, options),
    formatNumber: (value, numberOptions) => formatNumber(value, locale, numberOptions),
    formatCurrency: (value) => formatCurrency(value, locale),
    formatRelative: (value) => formatRelative(value, locale),
  };
}

const I18nContext = createContext<I18nContextValue>(
  buildValue(
    DEFAULT_PREFERENCES.language,
    DEFAULT_PREFERENCES.region,
    DEFAULT_PREFERENCES.timeZone,
    DEFAULT_PREFERENCES.dateFormat,
    DEFAULT_PREFERENCES.timeFormat,
  ),
);

export function I18nProvider({ children }: { children: ReactNode }) {
  const { prefs } = usePreferences();
  const { language, region, timeZone, dateFormat, timeFormat } = prefs;
  const value = useMemo(
    () => buildValue(language, region, timeZone, dateFormat, timeFormat),
    [language, region, timeZone, dateFormat, timeFormat],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

// Development aid: report dictionary mistakes (missing Filipino keys, placeholder mismatches) once.
if (import.meta.env.DEV) {
  const problems = checkDictionaries();
  if (problems.length > 0) console.warn(`[i18n] ${problems.length} dictionary problem(s):\n${problems.join("\n")}`);
}
