// User preferences — identical shape on the server (SPEC §3).

export type Theme = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";
export type Language = "en" | "fil";
/** medium "Dec 3, 2026" · long "December 3, 2026" · dmy "03/12/2026" · mdy "12/03/2026" · ymd "2026-12-03" */
export type DateFormat = "medium" | "long" | "dmy" | "mdy" | "ymd";
export type TimeFormat = "12h" | "24h";
/** --sw-zoom .9 / 1 / 1.125 / 1.25 */
export type FontSize = "small" | "default" | "large" | "xlarge";
export type ReducedMotion = "system" | "reduce";
export type Density = "comfortable" | "compact";
export type DistanceUnit = "km" | "mi";

export interface LocationPreferences {
  /** Only "Calapan City" is supported for now. */
  preferredCity: string;
  /** "" = all barangays; otherwise a Calapan barangay name. */
  defaultBarangay: string;
  /** Opt-in "sort by distance" using the browser only; never sent to the server. */
  useDeviceLocation: boolean;
  distanceUnit: DistanceUnit;
}

export interface NotificationChannels {
  inApp: boolean;
  email: boolean;
  push: boolean;
}

export interface NotificationCategories {
  reservationUpdates: boolean;
  reservationConfirmations: boolean;
  reservationCancellations: boolean;
  listingVerification: boolean;
  ownerVerification: boolean;
  messages: boolean;
  /** Always true (the server forces it). */
  accountSecurity: boolean;
  systemAnnouncements: boolean;
}

export type NotificationCategory = keyof NotificationCategories;

export interface NotificationPreferences {
  channels: NotificationChannels;
  categories: NotificationCategories;
}

export interface AccessibilityPreferences {
  reducedMotion: ReducedMotion;
  fontSize: FontSize;
  density: Density;
  enhancedFocus: boolean;
  keyboardShortcuts: boolean;
}

export interface DisplayPreferences {
  sidebarCollapsed: boolean;
}

export interface UserPreferences {
  theme: Theme;
  language: Language;
  /** ISO 3166 alpha-2, one of SUPPORTED_REGIONS. */
  region: string;
  /** IANA time zone, e.g. "Asia/Manila". */
  timeZone: string;
  dateFormat: DateFormat;
  timeFormat: TimeFormat;
  location: LocationPreferences;
  notifications: NotificationPreferences;
  accessibility: AccessibilityPreferences;
  display: DisplayPreferences;
}

/** Recursive partial used for PATCH /me/preferences and usePreferences().update(). */
export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K];
};

export type PreferencesPatch = DeepPartial<UserPreferences>;
