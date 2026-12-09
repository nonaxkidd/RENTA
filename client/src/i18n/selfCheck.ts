// Self-checks for the i18n layer (the client has no test runner).
// checkDictionaries() runs automatically in development (see I18nProvider.tsx).
import { runFormatSelfCheck } from "./format";
import { enNamespaces, type Namespace } from "./locales/en";
import { filNamespaces } from "./locales/fil";

type Messages = Readonly<Record<string, string>>;

function placeholders(text: string): string {
  return [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort().join(",");
}

/**
 * Every key starts with its namespace, no text is empty, the Filipino
 * dictionary has exactly the English keys, and both use the same {placeholders}.
 */
export function checkDictionaries(): string[] {
  const failures: string[] = [];
  const english: Record<Namespace, Messages> = enNamespaces;

  for (const namespace of Object.keys(english) as Namespace[]) {
    const enMessages = english[namespace];
    const filMessages = filNamespaces[namespace];

    for (const [key, text] of Object.entries(enMessages)) {
      if (!key.startsWith(`${namespace}.`)) failures.push(`${key}: key must start with "${namespace}."`);
      if (!text.trim()) failures.push(`${key}: empty English text`);
      const filText = Object.hasOwn(filMessages, key) ? filMessages[key] : undefined;
      if (filText === undefined || !filText.trim()) {
        failures.push(`${key}: missing Filipino text`);
        continue;
      }
      if (placeholders(text) !== placeholders(filText)) {
        failures.push(`${key}: placeholders differ (en {${placeholders(text)}} vs fil {${placeholders(filText)}})`);
      }
    }

    for (const key of Object.keys(filMessages)) {
      if (!Object.hasOwn(enMessages, key)) failures.push(`${key}: Filipino key has no English text`);
    }
  }

  return failures;
}

/** Dictionary checks plus the formatter checks; [] means everything passed. */
export function runI18nSelfCheck(): string[] {
  return [...checkDictionaries(), ...runFormatSelfCheck()];
}
