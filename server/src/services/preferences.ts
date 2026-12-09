import mongoose from "mongoose";
import { z } from "zod";
import { canonicalBarangay } from "../data/calapanBarangays";
import type { NotificationKind } from "../models/Notification";
import { UserPreference } from "../models/UserPreference";
import { firstIssueMessage, strictObjectError } from "../utils/validation";

/* ====================================================================================
 * Shape (SPEC §3 — identical on the client)
 * ==================================================================================== */

export type Theme = "light" | "dark" | "system";
export type Language = "en" | "fil";
/** medium "Dec 3, 2026" · long "December 3, 2026" · dmy "03/12/2026" · mdy "12/03/2026" · ymd "2026-12-03" */
export type DateFormat = "medium" | "long" | "dmy" | "mdy" | "ymd";
export type TimeFormat = "12h" | "24h";
/** --sw-zoom .9 / 1 / 1.125 / 1.25 */
export type FontSize = "small" | "default" | "large" | "xlarge";
export type DistanceUnit = "km" | "mi";

export const SUPPORTED_REGIONS = ["PH", "US", "CA", "GB", "AU", "NZ", "SG", "HK", "JP", "KR", "AE", "SA", "QA", "KW", "IT"] as const;
export type Region = (typeof SUPPORTED_REGIONS)[number];

/** The only supported city for now. */
export const SUPPORTED_CITIES = ["Calapan City"] as const;

export interface NotificationCategoryPreferences {
  reservationUpdates: boolean;
  reservationConfirmations: boolean;
  reservationCancellations: boolean;
  listingVerification: boolean;
  ownerVerification: boolean;
  messages: boolean;
  /** Always true: the server forces it on. */
  accountSecurity: boolean;
  systemAnnouncements: boolean;
}

export interface UserPreferences {
  theme: Theme;
  language: Language;
  /** One of SUPPORTED_REGIONS. */
  region: string;
  /** A valid IANA time zone. */
  timeZone: string;
  dateFormat: DateFormat;
  timeFormat: TimeFormat;
  location: {
    preferredCity: string;
    /** "" = all barangays; otherwise a Calapan barangay name (canonical spelling). */
    defaultBarangay: string;
    /** Opt-in "sort by distance" in the browser only; the location is never sent to the server. */
    useDeviceLocation: boolean;
    distanceUnit: DistanceUnit;
  };
  notifications: {
    channels: { inApp: boolean; email: boolean; push: boolean };
    categories: NotificationCategoryPreferences;
  };
  accessibility: {
    reducedMotion: "system" | "reduce";
    fontSize: FontSize;
    density: "comfortable" | "compact";
    enhancedFocus: boolean;
    keyboardShortcuts: boolean;
  };
  display: { sidebarCollapsed: boolean };
}

export type NotificationCategory = keyof NotificationCategoryPreferences;

export const NOTIFICATION_CATEGORIES = [
  "reservationUpdates",
  "reservationConfirmations",
  "reservationCancellations",
  "listingVerification",
  "ownerVerification",
  "messages",
  "accountSecurity",
  "systemAnnouncements",
] as const satisfies readonly NotificationCategory[];

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

export const DEFAULT_PREFERENCES: UserPreferences = deepFreeze({
  theme: "light",
  language: "en",
  region: "PH",
  timeZone: "Asia/Manila",
  dateFormat: "medium",
  timeFormat: "12h",
  location: {
    preferredCity: "Calapan City",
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
});

/* ====================================================================================
 * Validation
 * ==================================================================================== */

/** True when `Intl` accepts the zone (IANA names like "Asia/Manila", also "UTC"). */
export function isValidTimeZone(value: string): boolean {
  if (typeof value !== "string" || !value || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function onOff(label: string) {
  return z.boolean({ error: `${label} must be true or false.` });
}

const timeZoneMessage = "Choose a valid time zone, like Asia/Manila.";
const barangayMessage = "Choose a barangay in Calapan City, or leave it empty for all barangays.";

/** One schema per leaf value; the patch schema and the read-time cleanup both use these. */
const leaf = {
  theme: z.enum(["light", "dark", "system"], { error: "Theme must be light, dark or system." }),
  language: z.enum(["en", "fil"], { error: "Language must be English (en) or Filipino (fil)." }),
  region: z.enum(SUPPORTED_REGIONS, { error: "Choose a supported region." }),
  timeZone: z
    .string({ error: timeZoneMessage })
    .trim()
    .refine(isValidTimeZone, { error: timeZoneMessage }),
  dateFormat: z.enum(["medium", "long", "dmy", "mdy", "ymd"], { error: "Choose a supported date format." }),
  timeFormat: z.enum(["12h", "24h"], { error: "Time format must be 12h or 24h." }),
  location: {
    preferredCity: z.enum(SUPPORTED_CITIES, { error: "Calapan City is the only supported city for now." }),
    defaultBarangay: z
      .string({ error: barangayMessage })
      .trim()
      .max(60, { error: barangayMessage })
      .refine((value) => value === "" || canonicalBarangay(value) !== null, { error: barangayMessage })
      .transform((value) => (value === "" ? "" : canonicalBarangay(value) ?? value)),
    useDeviceLocation: onOff("Use device location"),
    distanceUnit: z.enum(["km", "mi"], { error: "Distance unit must be km or mi." }),
  },
  notifications: {
    channels: {
      inApp: onOff("In-app notifications"),
      email: onOff("Email notifications"),
      push: onOff("Push notifications"),
    },
    categories: {
      reservationUpdates: onOff("Reservation updates"),
      reservationConfirmations: onOff("Reservation confirmations"),
      reservationCancellations: onOff("Reservation cancellations"),
      listingVerification: onOff("Listing verification"),
      ownerVerification: onOff("Owner verification"),
      messages: onOff("Messages"),
      accountSecurity: onOff("Account security"),
      systemAnnouncements: onOff("System announcements"),
    },
  },
  accessibility: {
    reducedMotion: z.enum(["system", "reduce"], { error: "Reduced motion must be system or reduce." }),
    fontSize: z.enum(["small", "default", "large", "xlarge"], { error: "Choose a supported font size." }),
    density: z.enum(["comfortable", "compact"], { error: "Density must be comfortable or compact." }),
    enhancedFocus: onOff("Enhanced focus"),
    keyboardShortcuts: onOff("Keyboard shortcuts"),
  },
  display: {
    sidebarCollapsed: onOff("Collapsed sidebar"),
  },
};

const partialGroup = <T extends Record<string, z.ZodType>>(shape: T, label: string) =>
  z.strictObject(shape, strictObjectError(label)).partial();

/**
 * PATCH /me/preferences body: deep-partial and strict at every level (unknown keys are rejected
 * with a message naming them). Barangay names are returned in canonical spelling.
 */
export const preferencesPatchSchema = z
  .strictObject(
    {
      theme: leaf.theme,
      language: leaf.language,
      region: leaf.region,
      timeZone: leaf.timeZone,
      dateFormat: leaf.dateFormat,
      timeFormat: leaf.timeFormat,
      location: partialGroup(leaf.location, "location preference"),
      notifications: z
        .strictObject(
          {
            channels: partialGroup(leaf.notifications.channels, "notification channel"),
            categories: partialGroup(leaf.notifications.categories, "notification category"),
          },
          strictObjectError("notification preference")
        )
        .partial(),
      accessibility: partialGroup(leaf.accessibility, "accessibility preference"),
      display: partialGroup(leaf.display, "display preference"),
    },
    strictObjectError("preference")
  )
  .partial();

export type PreferencesPatch = z.input<typeof preferencesPatchSchema>;

/** Thrown by updatePreferences for invalid input. Map it to HTTP 400 `{ message, code }`. */
export class PreferencesValidationError extends Error {
  readonly status = 400 as const;
  readonly code = "INVALID_PREFERENCES" as const;

  constructor(message: string) {
    super(message);
    this.name = "PreferencesValidationError";
  }
}

/* ====================================================================================
 * Merge + persistence
 * ==================================================================================== */

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

type LeafTree = { [key: string]: z.ZodType | LeafTree };

function mergeLevel(defaults: Record<string, unknown>, leaves: LeafTree, stored: unknown): Record<string, unknown> {
  const source = isPlainObject(stored) ? stored : {};
  const out: Record<string, unknown> = {};
  for (const [key, fallback] of Object.entries(defaults)) {
    const node = leaves[key];
    if (node instanceof z.ZodType) {
      const value = source[key];
      const parsed = value === undefined ? null : node.safeParse(value);
      out[key] = parsed?.success ? parsed.data : fallback;
    } else {
      out[key] = mergeLevel(fallback as Record<string, unknown>, node, source[key]);
    }
  }
  return out;
}

/**
 * Stored (partial) preferences → complete UserPreferences: every missing or invalid value falls back
 * to its default, unknown keys are dropped, and accountSecurity is always on.
 */
export function mergePreferences(stored: unknown): UserPreferences {
  const merged = mergeLevel(DEFAULT_PREFERENCES as unknown as Record<string, unknown>, leaf as unknown as LeafTree, stored) as unknown as UserPreferences;
  merged.notifications.categories.accountSecurity = true;
  return merged;
}

function toObjectId(userId: string | mongoose.Types.ObjectId): mongoose.Types.ObjectId | null {
  if (userId instanceof mongoose.Types.ObjectId) return userId;
  return mongoose.isValidObjectId(userId) ? new mongoose.Types.ObjectId(String(userId)) : null;
}

/** Complete preferences for a user (defaults merged in). Does not create a document. */
export async function getPreferences(userId: string | mongoose.Types.ObjectId): Promise<UserPreferences> {
  const id = toObjectId(userId);
  if (!id) return mergePreferences(undefined);
  const doc = await UserPreference.findOne({ userId: id }).select("prefs").lean();
  return mergePreferences(doc?.prefs);
}

/** Preferences for many users in one query (for notifyRole / announcements). Missing users get the defaults. */
export async function getPreferencesForUsers(
  userIds: readonly (string | mongoose.Types.ObjectId)[]
): Promise<Map<string, UserPreferences>> {
  const ids = userIds.map(toObjectId).filter((id): id is mongoose.Types.ObjectId => id !== null);
  const docs = ids.length ? await UserPreference.find({ userId: { $in: ids } }).select("userId prefs").lean() : [];
  const stored = new Map(docs.map((doc) => [String(doc.userId), doc.prefs]));
  const result = new Map<string, UserPreferences>();
  for (const id of ids) result.set(String(id), mergePreferences(stored.get(String(id))));
  return result;
}

function flattenPatch(value: Record<string, unknown>, prefix: string, out: Record<string, unknown>) {
  for (const [key, child] of Object.entries(value)) {
    if (child === undefined) continue;
    const path = `${prefix}.${key}`;
    if (isPlainObject(child)) flattenPatch(child, path, out);
    else out[path] = child;
  }
}

/**
 * Validates `patch` (deep-partial), saves only the given values (upsert, dotted $set so parallel
 * saves of different keys don't clash), forces notifications.categories.accountSecurity = true,
 * and returns the complete merged preferences. Throws PreferencesValidationError (400) on bad input.
 */
export async function updatePreferences(
  userId: string | mongoose.Types.ObjectId,
  patch: PreferencesPatch
): Promise<UserPreferences> {
  const id = toObjectId(userId);
  if (!id) throw new PreferencesValidationError("Unknown user.");

  const parsed = preferencesPatchSchema.safeParse(patch ?? {});
  if (!parsed.success) throw new PreferencesValidationError(firstIssueMessage(parsed.error, "Check your preferences and try again."));

  const $set: Record<string, unknown> = {};
  flattenPatch(parsed.data as Record<string, unknown>, "prefs", $set);
  $set["prefs.notifications.categories.accountSecurity"] = true;

  const doc = await UserPreference.findOneAndUpdate(
    { userId: id },
    { $set },
    { upsert: true, returnDocument: "after" }
  )
    .select("prefs")
    .lean();
  return mergePreferences(doc?.prefs);
}

/* ====================================================================================
 * Notification categories (SPEC §4.6)
 * ==================================================================================== */

const CATEGORY_BY_KIND: Record<NotificationKind, NotificationCategory> = {
  reservation_requested: "reservationUpdates",
  reservation_approved: "reservationUpdates",
  payment_confirmed: "reservationConfirmations",
  reservation_rejected: "reservationCancellations",
  reservation_cancelled: "reservationCancellations",
  listing_removed: "reservationCancellations",
  listing_approved: "listingVerification",
  listing_disapproved: "listingVerification",
  listing_pending_review: "listingVerification",
  owner_verified: "ownerVerification",
  owner_rejected: "ownerVerification",
  owner_revision_requested: "ownerVerification",
  support_update: "messages",
  support_new: "messages",
  account_security: "accountSecurity",
  account_status: "accountSecurity",
  system_announcement: "systemAnnouncements",
};

/** The preference category that controls a notification kind. */
export function categoryForKind(kind: NotificationKind): NotificationCategory {
  return CATEGORY_BY_KIND[kind];
}

/** Kinds that always create the in-app notification (users can't turn them off). */
export const ESSENTIAL_KINDS = ["account_security", "account_status"] as const satisfies readonly NotificationKind[];

export function isEssentialKind(kind: NotificationKind): boolean {
  return (ESSENTIAL_KINDS as readonly NotificationKind[]).includes(kind);
}
