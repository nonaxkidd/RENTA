// Framework-free translation. Components use useI18n().t(); code outside React
// (lib/apiError.ts, services/api.ts, lib/userAgent.ts) calls translate().
import type { Language } from "../preferences/types";
import en, { type MessageKey } from "./locales/en";
import fil from "./locales/fil";

export type { MessageKey };
/** Known keys autocomplete; any string is accepted and falls back to English, then to the key itself. */
export type TranslationKey = MessageKey | (string & {});
export type TranslateVars = Readonly<Record<string, string | number>>;

const dictionaries: Readonly<Record<Language, Readonly<Record<string, string>>>> = { en, fil };

const warnedKeys = new Set<string>();

function lookup(dictionary: Readonly<Record<string, string>>, key: string): string | undefined {
  if (!Object.hasOwn(dictionary, key)) return undefined;
  const text = dictionary[key];
  return typeof text === "string" && text !== "" ? text : undefined;
}

/** Replaces {name} placeholders; unknown placeholders are left as they are. */
export function interpolate(template: string, vars?: TranslateVars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.hasOwn(vars, name) ? String(vars[name]) : match,
  );
}

/** The language currently applied to <html lang> (set by PreferencesProvider and the inline script). */
export function currentLanguage(): Language {
  if (typeof document === "undefined") return "en";
  return document.documentElement.lang.toLowerCase().startsWith("fil") ? "fil" : "en";
}

export function hasMessage(key: string): boolean {
  return lookup(dictionaries.en, key) !== undefined;
}

export function translate(key: TranslationKey, vars?: TranslateVars, lang: Language = currentLanguage()): string {
  const text = lookup(dictionaries[lang], key) ?? lookup(dictionaries.en, key);
  if (text === undefined) {
    if (import.meta.env.DEV && !warnedKeys.has(key)) {
      warnedKeys.add(key);
      console.warn(`[i18n] Missing translation key "${key}"`);
    }
    return interpolate(key, vars);
  }
  return interpolate(text, vars);
}
