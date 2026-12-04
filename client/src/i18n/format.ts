// Pure date/number formatting helpers. Components use the bound versions from
// useI18n(), which pass the user's language, time zone and formats.
import type { DateFormat, Language, TimeFormat } from "../preferences/types";

export type Locale = string;
export type DateInput = Date | string | number | null | undefined;

export interface DateFormatOptions {
  locale: Locale;
  /** IANA zone; an invalid zone falls back to Asia/Manila. */
  timeZone: string;
  dateFormat: DateFormat;
  timeFormat: TimeFormat;
}

export interface FormatDateExtra {
  /**
   * Calendar dates stored as UTC midnight (e.g. a reservation's intendedMoveIn)
   * are formatted in UTC so they never shift to the previous/next day.
   */
  dateOnly?: boolean;
}

export const FALLBACK_TIME_ZONE = "Asia/Manila";

export function localeFor(language: Language, region = "PH"): Locale {
  // Filipino translations are authored for the Philippines; English follows the selected region.
  return language === "fil" ? "fil-PH" : `en-${region}`;
}

/** Accepts Date | ISO string | epoch ms; returns null for missing or invalid input. */
export function toDate(input: DateInput): Date | null {
  if (input === null || input === undefined || input === "") return null;
  const date = input instanceof Date ? input : new Date(input);
  return Number.isNaN(date.getTime()) ? null : date;
}

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

function dateTimeFormat(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const cacheKey = `${locale}|${JSON.stringify(options)}`;
  let formatter = dateFormatters.get(cacheKey);
  if (!formatter) {
    try {
      formatter = new Intl.DateTimeFormat(locale, options);
    } catch {
      // Invalid time zone: keep the user's formats, use the platform zone.
      formatter = new Intl.DateTimeFormat(locale, { ...options, timeZone: FALLBACK_TIME_ZONE });
    }
    dateFormatters.set(cacheKey, formatter);
  }
  return formatter;
}

const numberFormatters = new Map<string, Intl.NumberFormat>();

function numberFormat(locale: string, options?: Intl.NumberFormatOptions): Intl.NumberFormat {
  const cacheKey = `${locale}|${JSON.stringify(options ?? {})}`;
  let formatter = numberFormatters.get(cacheKey);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, options);
    numberFormatters.set(cacheKey, formatter);
  }
  return formatter;
}

/** medium "Dec 3, 2026" · long "December 3, 2026" · dmy "03/12/2026" · mdy "12/03/2026" · ymd "2026-12-03" */
export function formatDate(input: DateInput, options: DateFormatOptions, extra?: FormatDateExtra): string {
  const date = toDate(input);
  if (!date) return "";
  const timeZone = extra?.dateOnly ? "UTC" : options.timeZone;

  switch (options.dateFormat) {
    case "dmy":
    case "mdy":
    case "ymd": {
      const parts = dateTimeFormat("en-US", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).formatToParts(date);
      const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
      const year = part("year");
      const month = part("month");
      const day = part("day");
      if (options.dateFormat === "dmy") return `${day}/${month}/${year}`;
      if (options.dateFormat === "mdy") return `${month}/${day}/${year}`;
      return `${year}-${month}-${day}`;
    }
    case "long":
      return dateTimeFormat(options.locale, { year: "numeric", month: "long", day: "numeric", timeZone }).format(date);
    case "medium":
    default:
      return dateTimeFormat(options.locale, { year: "numeric", month: "short", day: "numeric", timeZone }).format(date);
  }
}

/** 12h "3:05 PM" · 24h "15:05", in the preferred time zone. */
export function formatTime(input: DateInput, options: DateFormatOptions): string {
  const date = toDate(input);
  if (!date) return "";
  const format: Intl.DateTimeFormatOptions = options.timeFormat === "24h"
    ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: options.timeZone }
    : { hour: "numeric", minute: "2-digit", hourCycle: "h12", timeZone: options.timeZone };
  return dateTimeFormat(options.locale, format).format(date);
}

/** Date and time, e.g. "Dec 3, 2026, 3:05 PM" or "2026-12-03 15:05". */
export function formatDateTime(input: DateInput, options: DateFormatOptions): string {
  const date = toDate(input);
  if (!date) return "";
  const separator = options.dateFormat === "ymd" ? " " : ", ";
  return `${formatDate(date, options)}${separator}${formatTime(date, options)}`;
}

/** Locale-aware number; "" for null, undefined, NaN or ±Infinity. */
export function formatNumber(value: number | null | undefined, locale: Locale, options?: Intl.NumberFormatOptions): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "";
  return numberFormat(locale, options).format(value);
}

/** Philippine peso with the ₱ sign: whole amounts "₱5,000", others "₱1,234.50". */
export function formatCurrency(value: number | null | undefined, locale: Locale): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "";
  const digits = Number.isInteger(value) ? 0 : 2;
  try {
    const text = numberFormat(locale, {
      style: "currency",
      currency: "PHP",
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value);
    if (text.includes("₱")) return text;
  } catch {
    // Older engines without currencyDisplay "narrowSymbol": format by hand below.
  }
  const amount = formatNumber(Math.abs(value), locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${value < 0 ? "-" : ""}₱${amount}`;
}

const relativeFormatters = new Map<string, Intl.RelativeTimeFormat>();

/** "3 hours ago", "yesterday", "in 2 weeks" ("3 oras ang nakalipas", "kahapon" in Filipino). */
export function formatRelative(input: DateInput, locale: Locale, now: number = Date.now()): string {
  const date = toDate(input);
  if (!date) return "";
  let formatter = relativeFormatters.get(locale);
  if (!formatter) {
    formatter = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
    relativeFormatters.set(locale, formatter);
  }
  const seconds = (date.getTime() - now) / 1000;
  const abs = Math.abs(seconds);
  const minute = 60;
  const hour = 60 * minute;
  const day = 24 * hour;
  const week = 7 * day;
  if (abs < 45) return formatter.format(0, "second");
  if (abs < 45 * minute) return formatter.format(Math.round(seconds / minute), "minute");
  if (abs < 22 * hour) return formatter.format(Math.round(seconds / hour), "hour");
  if (abs < 6.5 * day) return formatter.format(Math.round(seconds / day), "day");
  if (abs < 4 * week) return formatter.format(Math.round(seconds / week), "week");
  if (abs < 365 * day) return formatter.format(Math.round(seconds / (30.4375 * day)), "month");
  return formatter.format(Math.round(seconds / (365.25 * day)), "year");
}

/**
 * Self-check for the helpers above (the client has no test runner).
 * Returns a list of failures; an empty list means every check passed.
 * Whitespace is normalized because ICU may use narrow no-break spaces.
 */
export function runFormatSelfCheck(): string[] {
  const failures: string[] = [];
  const clean = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");
  const expect = (label: string, actual: string, expected: string) => {
    if (clean(actual) !== expected) failures.push(`${label}: expected "${expected}", got "${clean(actual)}"`);
  };

  // 2026-12-03 07:05:09 UTC = 3:05 PM on Dec 3 in Manila.
  const sample = new Date("2026-12-03T07:05:09Z");
  const en: DateFormatOptions = { locale: "en-PH", timeZone: "Asia/Manila", dateFormat: "medium", timeFormat: "12h" };
  const fil: DateFormatOptions = { ...en, locale: "fil-PH" };

  expect("medium", formatDate(sample, en), "Dec 3, 2026");
  expect("long", formatDate(sample, { ...en, dateFormat: "long" }), "December 3, 2026");
  expect("dmy", formatDate(sample, { ...en, dateFormat: "dmy" }), "03/12/2026");
  expect("mdy", formatDate(sample, { ...en, dateFormat: "mdy" }), "12/03/2026");
  expect("ymd", formatDate(sample, { ...en, dateFormat: "ymd" }), "2026-12-03");
  expect("fil medium", formatDate(sample, fil), "Dis 3, 2026");
  expect("fil long", formatDate(sample, { ...fil, dateFormat: "long" }), "Disyembre 3, 2026");
  expect("12h", formatTime(sample, en), "3:05 PM");
  expect("24h", formatTime(sample, { ...en, timeFormat: "24h" }), "15:05");
  expect("24h midnight", formatTime(new Date("2026-12-02T16:05:00Z"), { ...en, timeFormat: "24h" }), "00:05");
  expect("date time", formatDateTime(sample, en), "Dec 3, 2026, 3:05 PM");
  expect("ymd date time", formatDateTime(sample, { ...en, dateFormat: "ymd", timeFormat: "24h" }), "2026-12-03 15:05");

  // Time zones: 20:00 UTC is already the next day in Manila but not in New York.
  const lateUtc = new Date("2026-12-03T20:00:00Z");
  expect("zone Manila", formatDate(lateUtc, { ...en, dateFormat: "ymd" }), "2026-12-04");
  expect("zone New York", formatDate(lateUtc, { ...en, dateFormat: "ymd", timeZone: "America/New_York" }), "2026-12-03");
  expect("invalid zone", formatDate(lateUtc, { ...en, dateFormat: "ymd", timeZone: "Not/AZone" }), "2026-12-04");
  expect("date only", formatDate("2026-12-03T00:00:00.000Z", { ...en, dateFormat: "ymd", timeZone: "America/Los_Angeles" }, { dateOnly: true }), "2026-12-03");
  expect("invalid date", formatDate("not a date", en), "");
  expect("missing date", formatDate(undefined, en), "");

  expect("currency whole", formatCurrency(5000, "en-PH"), "₱5,000");
  expect("currency cents", formatCurrency(1234.5, "en-PH"), "₱1,234.50");
  expect("currency fil", formatCurrency(1234.5, "fil-PH"), "₱1,234.50");
  expect("currency NaN", formatCurrency(Number.NaN, "en-PH"), "");
  expect("number", formatNumber(1234567.891, "en-PH"), "1,234,567.891");

  const now = sample.getTime();
  expect("relative hours", formatRelative(now - 3 * 3600_000, "en-PH", now), "3 hours ago");
  expect("relative yesterday", formatRelative(now - 24 * 3600_000, "en-PH", now), "yesterday");
  expect("relative fil", formatRelative(now - 3 * 3600_000, "fil-PH", now), "3 oras ang nakalipas");
  expect("relative future", formatRelative(now + 14 * 86400_000, "en-PH", now), "in 2 weeks");
  expect("relative now", formatRelative(now - 5_000, "en-PH", now), "now");

  return failures;
}
