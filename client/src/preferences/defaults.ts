import type {
  DateFormat,
  Density,
  DistanceUnit,
  FontSize,
  Language,
  PreferencesPatch,
  ReducedMotion,
  ResolvedTheme,
  Theme,
  TimeFormat,
  UserPreferences,
} from "./types";

export const THEMES: readonly Theme[] = ["light", "dark"];
export const LANGUAGES: readonly Language[] = ["en", "fil"];
export const DATE_FORMATS: readonly DateFormat[] = ["medium", "long", "dmy", "mdy", "ymd"];
export const TIME_FORMATS: readonly TimeFormat[] = ["12h", "24h"];
export const FONT_SIZES: readonly FontSize[] = ["small", "default", "large", "xlarge"];
export const REDUCED_MOTION_OPTIONS: readonly ReducedMotion[] = ["system", "reduce"];
export const DENSITIES: readonly Density[] = ["comfortable", "compact"];
export const DISTANCE_UNITS: readonly DistanceUnit[] = ["km", "mi"];

/** Regions the server accepts for prefs.region (SPEC §3). */
export const SUPPORTED_REGIONS = [
  "PH", "US", "CA", "GB", "AU", "NZ", "SG", "HK", "JP", "KR", "AE", "SA", "QA", "KW", "IT",
] as const;
export type Region = (typeof SUPPORTED_REGIONS)[number];

/** Value written to --sw-zoom for each text size. */
export const FONT_SIZE_ZOOM: Readonly<Record<FontSize, number>> = {
  small: 0.9,
  default: 1,
  large: 1.125,
  xlarge: 1.25,
};

/** <meta name="theme-color"> per resolved theme. */
export const THEME_COLORS: Readonly<Record<ResolvedTheme, string>> = {
  light: "#ffffff",
  dark: "#161d1a",
};

export const DEFAULT_TIME_ZONE = "Asia/Manila";
export const DEFAULT_CITY = "Calapan City";

export const DEFAULT_PREFERENCES: UserPreferences = {
  theme: "light",
  language: "en",
  region: "PH",
  timeZone: DEFAULT_TIME_ZONE,
  dateFormat: "medium",
  timeFormat: "12h",
  location: {
    preferredCity: DEFAULT_CITY,
    defaultBarangay: "",
    useDeviceLocation: false,
    distanceUnit: "km",
  },
  notifications: {
    channels: { inApp: true, email: false, push: false },
    categories: {
      reservationUpdates: true,
      reservationConfirmations: true,
      reservationCancellations: true,
      listingVerification: true,
      ownerVerification: true,
      messages: true,
      accountSecurity: true,
      systemAnnouncements: true,
    },
  },
  accessibility: {
    reducedMotion: "system",
    fontSize: "default",
    density: "comfortable",
    enhancedFocus: false,
    keyboardShortcuts: false,
  },
  display: { sidebarCollapsed: false },
};

/** localStorage key of the non-sensitive preference cache (read by the inline script in index.html). */
export const PREFS_STORAGE_KEY = "renta_prefs";

type Dict = Record<string, unknown>;

function isRecord(value: unknown): value is Dict {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUnsafeKey(key: string): boolean {
  return key === "__proto__" || key === "constructor" || key === "prototype";
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function shortText(value: unknown, fallback: string, max = 80): string {
  return typeof value === "string" && value.length <= max ? value.trim() : fallback;
}

const timeZoneCache = new Map<string, boolean>();

/** True when the browser accepts the IANA zone name (same check the server uses). */
export function isValidTimeZone(timeZone: string): boolean {
  if (!timeZone) return false;
  const known = timeZoneCache.get(timeZone);
  if (known !== undefined) return known;
  let valid = true;
  try {
    new Intl.DateTimeFormat("en", { timeZone });
  } catch {
    valid = false;
  }
  timeZoneCache.set(timeZone, valid);
  return valid;
}

/**
 * Builds a complete, valid UserPreferences from anything (server JSON, the
 * localStorage cache, a merged patch). Unknown or invalid values fall back to
 * `base`. accountSecurity is always true.
 */
export function normalizePreferences(input: unknown, base: UserPreferences = DEFAULT_PREFERENCES): UserPreferences {
  const src = isRecord(input) ? input : {};
  const location = isRecord(src.location) ? src.location : {};
  const notifications = isRecord(src.notifications) ? src.notifications : {};
  const channels = isRecord(notifications.channels) ? notifications.channels : {};
  const categories = isRecord(notifications.categories) ? notifications.categories : {};
  const accessibility = isRecord(src.accessibility) ? src.accessibility : {};
  const display = isRecord(src.display) ? src.display : {};

  const regionInput = typeof src.region === "string" ? src.region.toUpperCase() : "";
  const region = (SUPPORTED_REGIONS as readonly string[]).includes(regionInput) ? regionInput : base.region;
  const timeZone = typeof src.timeZone === "string" && isValidTimeZone(src.timeZone) ? src.timeZone : base.timeZone;
  const preferredCity = shortText(location.preferredCity, base.location.preferredCity);

  return {
    theme: oneOf(src.theme, THEMES, base.theme),
    language: oneOf(src.language, LANGUAGES, base.language),
    region,
    timeZone,
    dateFormat: oneOf(src.dateFormat, DATE_FORMATS, base.dateFormat),
    timeFormat: oneOf(src.timeFormat, TIME_FORMATS, base.timeFormat),
    location: {
      preferredCity: preferredCity || base.location.preferredCity,
      defaultBarangay: shortText(location.defaultBarangay, base.location.defaultBarangay),
      useDeviceLocation: bool(location.useDeviceLocation, base.location.useDeviceLocation),
      distanceUnit: oneOf(location.distanceUnit, DISTANCE_UNITS, base.location.distanceUnit),
    },
    notifications: {
      channels: {
        inApp: bool(channels.inApp, base.notifications.channels.inApp),
        email: bool(channels.email, base.notifications.channels.email),
        push: bool(channels.push, base.notifications.channels.push),
      },
      categories: {
        reservationUpdates: bool(categories.reservationUpdates, base.notifications.categories.reservationUpdates),
        reservationConfirmations: bool(categories.reservationConfirmations, base.notifications.categories.reservationConfirmations),
        reservationCancellations: bool(categories.reservationCancellations, base.notifications.categories.reservationCancellations),
        listingVerification: bool(categories.listingVerification, base.notifications.categories.listingVerification),
        ownerVerification: bool(categories.ownerVerification, base.notifications.categories.ownerVerification),
        messages: bool(categories.messages, base.notifications.categories.messages),
        accountSecurity: true,
        systemAnnouncements: bool(categories.systemAnnouncements, base.notifications.categories.systemAnnouncements),
      },
    },
    accessibility: {
      reducedMotion: oneOf(accessibility.reducedMotion, REDUCED_MOTION_OPTIONS, base.accessibility.reducedMotion),
      fontSize: oneOf(accessibility.fontSize, FONT_SIZES, base.accessibility.fontSize),
      density: oneOf(accessibility.density, DENSITIES, base.accessibility.density),
      enhancedFocus: bool(accessibility.enhancedFocus, base.accessibility.enhancedFocus),
      keyboardShortcuts: bool(accessibility.keyboardShortcuts, base.accessibility.keyboardShortcuts),
    },
    display: {
      sidebarCollapsed: bool(display.sidebarCollapsed, base.display.sidebarCollapsed),
    },
  };
}

function deepMerge(base: unknown, patch: unknown): unknown {
  if (patch === undefined) return base;
  if (!isRecord(base) || !isRecord(patch)) return patch;
  const out: Dict = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined || isUnsafeKey(key)) continue;
    out[key] = isRecord(value) && isRecord(base[key]) ? deepMerge(base[key], value) : value;
  }
  return out;
}

/** Applies a deep-partial patch; invalid patch values are ignored (the previous value stays). */
export function mergePreferences(base: UserPreferences, patch: PreferencesPatch): UserPreferences {
  return normalizePreferences(deepMerge(base, patch), base);
}

function pickPaths(source: unknown, patch: unknown): unknown {
  if (!isRecord(patch) || !isRecord(source)) return source;
  const out: Dict = {};
  for (const key of Object.keys(patch)) {
    if (isUnsafeKey(key) || !(key in source)) continue;
    out[key] = isRecord(patch[key]) ? pickPaths(source[key], patch[key]) : source[key];
  }
  return out;
}

/** The values `source` holds at every path `patch` touches — used to undo a failed optimistic update. */
export function pickPatchedValues(source: UserPreferences, patch: PreferencesPatch): PreferencesPatch {
  return pickPaths(source, patch) as PreferencesPatch;
}

export function resolveTheme(theme: Theme, systemPrefersDark: boolean): ResolvedTheme {
  if (theme === "system") return systemPrefersDark ? "dark" : "light";
  return theme;
}

/**
 * Reads the local cache (appearance, language, formats, accessibility, display).
 * Location and notification settings are never cached; they come from the server.
 */
export function readCachedPreferences(): UserPreferences {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    return normalizePreferences(raw ? JSON.parse(raw) : null);
  } catch {
    return normalizePreferences(null);
  }
}

export function writeCachedPreferences(prefs: UserPreferences): void {
  const cached = {
    theme: prefs.theme,
    language: prefs.language,
    region: prefs.region,
    timeZone: prefs.timeZone,
    dateFormat: prefs.dateFormat,
    timeFormat: prefs.timeFormat,
    accessibility: prefs.accessibility,
    display: prefs.display,
  };
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(cached));
  } catch {
    // Storage full or blocked (private mode): the cache is only an optimization.
  }
}
