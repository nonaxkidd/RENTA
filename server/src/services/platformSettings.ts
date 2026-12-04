import mongoose from "mongoose";
import { z } from "zod";
import { PlatformSetting, PLATFORM_SETTINGS_KEY } from "../models/PlatformSetting";
import { User } from "../models/User";
import { firstIssueMessage, strictObjectError } from "../utils/validation";

/* ====================================================================================
 * Types
 * ==================================================================================== */

export const PAYMENT_METHODS = ["gcash", "paymaya", "grab_pay", "card"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  gcash: "GCash",
  paymaya: "Maya",
  grab_pay: "GrabPay",
  card: "Card",
};

export const ANNOUNCEMENT_TONES = ["info", "warning", "critical"] as const;
export type AnnouncementTone = (typeof ANNOUNCEMENT_TONES)[number];

export interface BrandingSettings {
  platformName: string;
  tagline: string;
  supportEmail: string;
  supportPhone: string;
}

export interface ReservationSettings {
  paymentWindowHours: number;
  downPaymentMonths: number;
  minLeadDays: number;
  maxAdvanceDays: number;
  requireRejectionComment: boolean;
  enforceFifo: boolean;
  allowTenantCancellation: boolean;
  maxNoteLength: number;
  paymentMethods: PaymentMethod[];
}

export interface UploadSettings {
  listingPhotoMaxMB: number;
  documentMaxMB: number;
  panoramaMaxMB: number;
  tourCaptureMaxMB: number;
  avatarMaxMB: number;
}

export interface ListingVerificationSettings {
  requireVerifiedOwner: boolean;
  requirePhoto: boolean;
  minDescriptionLength: number;
  maxPanoramas: number;
  reReviewOnContentEdit: boolean;
}

export interface DocumentVerificationSettings {
  requireGovernmentId: boolean;
  requireProofOfAuthority: boolean;
  acceptPdf: boolean;
  allowResubmissionAfterRejection: boolean;
}

export interface AccountInactivitySettings {
  sessionLifetimeDays: number;
  sessionIdleTimeoutMinutes: number;
  adminSessionIdleTimeoutMinutes: number;
  deactivateInactiveAfterDays: number;
  includeAdmins: boolean;
}

export interface AnnouncementSettings {
  enabled: boolean;
  message: string;
  tone: AnnouncementTone;
}

export interface NotificationSettings {
  inAppEnabled: boolean;
  emailEnabled: boolean;
  pushEnabled: boolean;
  announcement: AnnouncementSettings;
}

export interface SecuritySettings {
  maxSuperAdmins: number;
  requirePasswordChangeOnFirstLogin: boolean;
  minPasswordLength: number;
  adminMinPasswordLength: number;
}

export interface PlatformSettings {
  branding: BrandingSettings;
  reservations: ReservationSettings;
  uploads: UploadSettings;
  listingVerification: ListingVerificationSettings;
  documentVerification: DocumentVerificationSettings;
  accountInactivity: AccountInactivitySettings;
  notifications: NotificationSettings;
  security: SecuritySettings;
}

export const PLATFORM_SETTINGS_SECTIONS = [
  "branding",
  "reservations",
  "uploads",
  "listingVerification",
  "documentVerification",
  "accountInactivity",
  "notifications",
  "security",
] as const satisfies readonly (keyof PlatformSettings)[];

export type PlatformSettingsSection = (typeof PLATFORM_SETTINGS_SECTIONS)[number];

/** Saving these sections requires the super admin's password (SPEC §4.4). */
export const SETTINGS_SECTIONS_REQUIRING_PASSWORD = [
  "security",
  "accountInactivity",
] as const satisfies readonly PlatformSettingsSection[];

export function isPlatformSettingsSection(value: unknown): value is PlatformSettingsSection {
  return typeof value === "string" && (PLATFORM_SETTINGS_SECTIONS as readonly string[]).includes(value);
}

/* ====================================================================================
 * Defaults — every value reproduces the behavior the code had before settings existed
 * (SPEC §5.1 + server audit). Where a key is new behavior decided by the SPEC it says so.
 * ==================================================================================== */

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = deepFreeze({
  branding: {
    platformName: "RENTA", // name shown in the app header, page titles and emails
    tagline: "Long-term rentals in Calapan City.", // short line under the name on public pages
    supportEmail: "", // public contact email for help pages; "" = not shown
    supportPhone: "", // public contact number for help pages; "" = not shown
  },
  reservations: {
    paymentWindowHours: 24, // hours a tenant has to pay the down payment after the owner approves (was PAYMENT_WINDOW_MS)
    downPaymentMonths: 1, // down payment = monthly price × this; the amount is snapshotted at approval (was listing.price)
    minLeadDays: 0, // move-in must be at least this many days after now; 0 = any future date (was moveIn > now)
    maxAdvanceDays: 0, // furthest move-in date tenants may request, in days from now; 0 = no limit (none before)
    requireRejectionComment: true, // owners must write a comment when they decline a request (was always required)
    enforceFifo: true, // owners must decide the earliest active request per listing first (was always on); off still allows only one unpaid approval per listing
    allowTenantCancellation: true, // tenants may cancel queued or payment-pending requests (was always allowed)
    maxNoteLength: 1000, // max characters for tenant notes and owner responses; can only go lower (schema maxlength 1000)
    paymentMethods: ["gcash", "paymaya", "grab_pay", "card"], // PayMongo checkout methods (was the hardcoded payment_method_types)
  },
  uploads: {
    listingPhotoMaxMB: 5, // listing cover photo size limit (was the shared 5 MB multer limit)
    documentMaxMB: 5, // owner verification document size limit, per file (was the shared 5 MB multer limit)
    panoramaMaxMB: 15, // 360° photo size limit (was uploadPanorama 15 MB)
    tourCaptureMaxMB: 8, // phone-tour capture size limit, per photo (was uploadTourCaptures 8 MB)
    avatarMaxMB: 2, // profile photo size limit (new, SPEC)
  },
  listingVerification: {
    requireVerifiedOwner: true, // admins can approve a listing only after its owner is verified (was always required); public pages always hide unverified owners' listings
    requirePhoto: true, // a photo link is required when a listing is created (was always required)
    minDescriptionLength: 1, // minimum description length in characters; 1 = any non-empty description (was a truthiness check)
    maxPanoramas: 5, // max 360° room photos per listing; can only go lower (Listing schema caps it at 5)
    reReviewOnContentEdit: true, // editing title, description, price, location, photo or 360° link sends an approved listing back to review (was always on)
  },
  documentVerification: {
    requireGovernmentId: true, // owners must upload a government ID (was always required)
    requireProofOfAuthority: true, // owners must upload proof they own or manage the property (was always required)
    acceptPdf: true, // PDF documents are accepted besides JPEG, PNG and WebP (was accepted)
    allowResubmissionAfterRejection: true, // rejected owners may sign in and resubmit documents (new, SPEC §1.2)
  },
  accountInactivity: {
    sessionLifetimeDays: 7, // how long a sign-in lasts (was JWT expiresIn "7d")
    sessionIdleTimeoutMinutes: 0, // sign tenants and owners out after this many idle minutes; 0 = off (none before)
    adminSessionIdleTimeoutMinutes: 0, // same for admins and super admins; 0 = off (none before)
    deactivateInactiveAfterDays: 0, // deactivate accounts with no sign-in for this many days; 0 = off (none before)
    includeAdmins: false, // also deactivate inactive admins (never super admins)
  },
  notifications: {
    inAppEnabled: true, // platform-wide switch for in-app notifications (account security and status always go out)
    emailEnabled: true, // platform allows email notifications for users who turn them on (users default to off)
    pushEnabled: true, // platform allows push notifications for users who turn them on (needs VAPID keys)
    announcement: {
      enabled: false, // show a banner to everyone
      message: "", // banner text, up to 280 characters
      tone: "info", // banner style: info, warning or critical
    },
  },
  security: {
    maxSuperAdmins: 1, // RENTA provisions one root Super Admin through the server console.
    requirePasswordChangeOnFirstLogin: true, // accounts created by admins must choose a new password at first sign-in (new, SPEC §1.2)
    minPasswordLength: 8, // minimum password length for tenants and owners (was 8)
    adminMinPasswordLength: 12, // minimum password length for admins and super admins (new, SPEC; was 8)
  },
});

/* ====================================================================================
 * Validation (zod, strict, bounded, per section)
 * ==================================================================================== */

function wholeNumber(label: string, min: number, max: number) {
  const message = `${label} must be a whole number from ${min} to ${max}.`;
  return z
    .number({ error: message })
    .int({ error: message })
    .min(min, { error: message })
    .max(max, { error: message });
}

function zeroOrRange(label: string, min: number, max: number, zeroMeans: string) {
  const message = `${label} must be 0 (${zeroMeans}) or a whole number from ${min} to ${max}.`;
  return z
    .number({ error: message })
    .int({ error: message })
    .refine((value) => value === 0 || (value >= min && value <= max), { error: message });
}

function onOff(label: string) {
  return z.boolean({ error: `${label} must be on or off.` });
}

function text(label: string, max: number, min = 0) {
  const message = min > 0 ? `${label} must be ${min} to ${max} characters.` : `${label} can be at most ${max} characters.`;
  return z
    .string({ error: `${label} must be text.` })
    .trim()
    .min(min, { error: message })
    .max(max, { error: message });
}

const emailFormat = z.email();
const PH_MOBILE = /^(09\d{9}|\+639\d{9})$/;

/** PH mobile (09XXXXXXXXX / +639XXXXXXXXX) or a landline-ish number starting with 0, (0 or +63. */
function isPhoneLike(value: string): boolean {
  if (PH_MOBILE.test(value.replace(/[\s-]/g, ""))) return true;
  if (!/^(\+63|\(?0)[\d\s()-]+$/.test(value)) return false;
  const digits = value.replace(/\D/g, "").length;
  return digits >= 7 && digits <= 13;
}

const brandingShape = {
  platformName: text("Platform name", 40, 2),
  tagline: text("Tagline", 120),
  supportEmail: text("Support email", 254)
    .toLowerCase()
    .refine((value) => value === "" || emailFormat.safeParse(value).success, {
      error: "Enter a valid support email, or leave it empty.",
    }),
  supportPhone: text("Support phone", 20).refine((value) => value === "" || isPhoneLike(value), {
    error: "Enter a Philippine mobile or landline number, or leave it empty.",
  }),
};

const downPaymentMessage = "Down payment must be 0.5 to 3 months, in steps of 0.5.";

const reservationsShape = {
  paymentWindowHours: wholeNumber("Payment window (hours)", 1, 168),
  downPaymentMonths: z
    .number({ error: downPaymentMessage })
    .min(0.5, { error: downPaymentMessage })
    .max(3, { error: downPaymentMessage })
    .multipleOf(0.5, { error: downPaymentMessage }),
  minLeadDays: wholeNumber("Minimum notice before move-in (days)", 0, 30),
  maxAdvanceDays: zeroOrRange("Furthest move-in date (days ahead)", 30, 730, "no limit"),
  requireRejectionComment: onOff("Require a comment when declining"),
  enforceFifo: onOff("First come, first served review"),
  allowTenantCancellation: onOff("Tenant cancellation"),
  maxNoteLength: wholeNumber("Maximum note length", 100, 1000),
  paymentMethods: z
    .array(z.enum(PAYMENT_METHODS, { error: "Choose payment methods from GCash, Maya, GrabPay and card." }), {
      error: "Payment methods must be a list.",
    })
    .min(1, { error: "Keep at least one payment method." })
    .refine((list) => new Set(list).size === list.length, { error: "List each payment method once." }),
};

const uploadsShape = {
  listingPhotoMaxMB: wholeNumber("Listing photo limit (MB)", 1, 25),
  documentMaxMB: wholeNumber("Document limit (MB)", 1, 25),
  panoramaMaxMB: wholeNumber("360° photo limit (MB)", 1, 25),
  tourCaptureMaxMB: wholeNumber("Tour capture limit (MB)", 1, 25),
  avatarMaxMB: wholeNumber("Profile photo limit (MB)", 1, 5),
};

const listingVerificationShape = {
  requireVerifiedOwner: onOff("Require a verified owner"),
  requirePhoto: onOff("Require a photo"),
  minDescriptionLength: wholeNumber("Minimum description length", 1, 1000),
  maxPanoramas: wholeNumber("Maximum 360° photos per listing", 1, 5),
  reReviewOnContentEdit: onOff("Send edited listings back to review"),
};

const documentVerificationShape = {
  requireGovernmentId: onOff("Require a government ID"),
  requireProofOfAuthority: onOff("Require proof of authority"),
  acceptPdf: onOff("Accept PDF files"),
  allowResubmissionAfterRejection: onOff("Resubmission after rejection"),
};

const accountInactivityShape = {
  sessionLifetimeDays: wholeNumber("Session lifetime (days)", 1, 30),
  sessionIdleTimeoutMinutes: zeroOrRange("Idle timeout (minutes)", 5, 1440, "off"),
  adminSessionIdleTimeoutMinutes: zeroOrRange("Administrator idle timeout (minutes)", 5, 1440, "off"),
  deactivateInactiveAfterDays: zeroOrRange("Inactivity deactivation (days)", 30, 1095, "off"),
  includeAdmins: onOff("Include administrators"),
};

const announcementShape = {
  enabled: onOff("Announcement banner"),
  message: text("Announcement message", 280),
  tone: z.enum(ANNOUNCEMENT_TONES, { error: "Announcement tone must be info, warning or critical." }),
};

const announcementSchema = z
  .strictObject(announcementShape, strictObjectError("announcement setting"))
  .superRefine((value, ctx) => {
    if (value.enabled && !value.message) {
      ctx.addIssue({ code: "custom", path: ["message"], message: "Write the announcement before turning the banner on." });
    }
  });

const notificationsShape = {
  inAppEnabled: onOff("In-app notifications"),
  emailEnabled: onOff("Email notifications"),
  pushEnabled: onOff("Push notifications"),
  announcement: announcementSchema,
};

const securityShape = {
  maxSuperAdmins: wholeNumber("Maximum super admins", 1, 1),
  requirePasswordChangeOnFirstLogin: onOff("Password change at first sign-in"),
  minPasswordLength: wholeNumber("Minimum password length", 8, 32),
  adminMinPasswordLength: wholeNumber("Administrator minimum password length", 10, 32),
};

/** One strict, bounded zod schema per section (cross-field rules included). */
export const platformSettingsSectionSchemas = {
  branding: z.strictObject(brandingShape, strictObjectError("branding setting")),
  reservations: z
    .strictObject(reservationsShape, strictObjectError("reservation setting"))
    .superRefine((value, ctx) => {
      if (value.maxAdvanceDays !== 0 && value.maxAdvanceDays <= value.minLeadDays) {
        ctx.addIssue({
          code: "custom",
          path: ["maxAdvanceDays"],
          message: "The furthest move-in date must be later than the minimum notice.",
        });
      }
    }),
  uploads: z.strictObject(uploadsShape, strictObjectError("upload setting")),
  listingVerification: z.strictObject(listingVerificationShape, strictObjectError("listing verification setting")),
  documentVerification: z
    .strictObject(documentVerificationShape, strictObjectError("document verification setting"))
    .superRefine((value, ctx) => {
      if (!value.requireGovernmentId && !value.requireProofOfAuthority) {
        ctx.addIssue({
          code: "custom",
          path: ["requireGovernmentId"],
          message: "Require at least one document: a government ID or proof of authority.",
        });
      }
    }),
  accountInactivity: z.strictObject(accountInactivityShape, strictObjectError("session setting")),
  notifications: z.strictObject(notificationsShape, strictObjectError("notification setting")),
  security: z
    .strictObject(securityShape, strictObjectError("security setting"))
    .superRefine((value, ctx) => {
      if (value.adminMinPasswordLength < value.minPasswordLength) {
        ctx.addIssue({
          code: "custom",
          path: ["adminMinPasswordLength"],
          message: "The administrator minimum password length can't be shorter than the minimum for everyone else.",
        });
      }
    }),
} satisfies Record<PlatformSettingsSection, z.ZodType>;

/** The whole settings document (strict: unknown sections are rejected). */
export const platformSettingsSchema = z.strictObject(platformSettingsSectionSchemas, strictObjectError("settings section"));

// Keep the hand-written interfaces and the zod schema in sync (compile-time only).
type AssertAssignable<T extends U, U> = T;
export type PlatformSettingsSchemaCheck = [
  AssertAssignable<z.infer<typeof platformSettingsSchema>, PlatformSettings>,
  AssertAssignable<PlatformSettings, z.infer<typeof platformSettingsSchema>>,
];

/** Raw (unrefined) shapes, used for per-key validation and for building patch schemas. */
const SECTION_SHAPES: Record<PlatformSettingsSection, Record<string, z.ZodType>> = {
  branding: brandingShape,
  reservations: reservationsShape,
  uploads: uploadsShape,
  listingVerification: listingVerificationShape,
  documentVerification: documentVerificationShape,
  accountInactivity: accountInactivityShape,
  notifications: notificationsShape,
  security: securityShape,
};

/** Nested objects inside a section whose patch may be partial too. */
const NESTED_SHAPES: Partial<Record<PlatformSettingsSection, Record<string, Record<string, z.ZodType>>>> = {
  notifications: { announcement: announcementShape },
};

function buildPatchSchema(section: PlatformSettingsSection) {
  const patchShape: Record<string, z.ZodType> = {};
  for (const [key, schema] of Object.entries(SECTION_SHAPES[section])) {
    const nested = NESTED_SHAPES[section]?.[key];
    patchShape[key] = nested
      ? z.strictObject(nested, strictObjectError(`${key} setting`)).partial().optional()
      : schema.optional();
  }
  return z.strictObject(patchShape, strictObjectError(`${PLATFORM_SETTINGS_LABELS[section].label.toLowerCase()} setting`));
}

/* ====================================================================================
 * Labels and audit descriptions
 * ==================================================================================== */

export const PLATFORM_SETTINGS_LABELS: Record<PlatformSettingsSection, { label: string; keys: Record<string, string> }> = {
  branding: {
    label: "Branding",
    keys: {
      platformName: "Platform name",
      tagline: "Tagline",
      supportEmail: "Support email",
      supportPhone: "Support phone",
    },
  },
  reservations: {
    label: "Reservations",
    keys: {
      paymentWindowHours: "Payment window (hours)",
      downPaymentMonths: "Down payment (months of rent)",
      minLeadDays: "Minimum notice before move-in (days)",
      maxAdvanceDays: "Furthest move-in date (days ahead)",
      requireRejectionComment: "Require a comment when declining",
      enforceFifo: "First come, first served review",
      allowTenantCancellation: "Tenants can cancel requests",
      maxNoteLength: "Maximum note length (characters)",
      paymentMethods: "Payment methods",
    },
  },
  uploads: {
    label: "Uploads",
    keys: {
      listingPhotoMaxMB: "Listing photo limit (MB)",
      documentMaxMB: "Document limit (MB)",
      panoramaMaxMB: "360° photo limit (MB)",
      tourCaptureMaxMB: "Tour capture limit (MB)",
      avatarMaxMB: "Profile photo limit (MB)",
    },
  },
  listingVerification: {
    label: "Listing verification",
    keys: {
      requireVerifiedOwner: "Require a verified owner before approval",
      requirePhoto: "Require a photo",
      minDescriptionLength: "Minimum description length (characters)",
      maxPanoramas: "Maximum 360° photos per listing",
      reReviewOnContentEdit: "Send edited listings back to review",
    },
  },
  documentVerification: {
    label: "Document verification",
    keys: {
      requireGovernmentId: "Require a government ID",
      requireProofOfAuthority: "Require proof of authority",
      acceptPdf: "Accept PDF files",
      allowResubmissionAfterRejection: "Allow resubmission after rejection",
    },
  },
  accountInactivity: {
    label: "Sessions and inactivity",
    keys: {
      sessionLifetimeDays: "Session lifetime (days)",
      sessionIdleTimeoutMinutes: "Idle timeout for tenants and owners (minutes)",
      adminSessionIdleTimeoutMinutes: "Idle timeout for administrators (minutes)",
      deactivateInactiveAfterDays: "Deactivate inactive accounts after (days)",
      includeAdmins: "Include administrators in inactivity deactivation",
    },
  },
  notifications: {
    label: "Notifications",
    keys: {
      inAppEnabled: "In-app notifications",
      emailEnabled: "Email notifications",
      pushEnabled: "Push notifications",
      announcement: "Announcement",
      "announcement.enabled": "Announcement banner",
      "announcement.message": "Announcement message",
      "announcement.tone": "Announcement tone",
    },
  },
  security: {
    label: "Security",
    keys: {
      maxSuperAdmins: "Maximum super admins",
      requirePasswordChangeOnFirstLogin: "Require a password change at first sign-in",
      minPasswordLength: "Minimum password length (tenants and owners)",
      adminMinPasswordLength: "Minimum password length (administrators)",
    },
  },
};

/** What 0 means for keys where 0 switches the rule off. */
const ZERO_MEANS: Record<string, string> = {
  minLeadDays: "any future date",
  maxAdvanceDays: "no limit",
  sessionIdleTimeoutMinutes: "off",
  adminSessionIdleTimeoutMinutes: "off",
  deactivateInactiveAfterDays: "off",
};

function formatSettingValue(key: string, value: unknown): string {
  const leaf = key.split(".").pop() ?? key;
  if (value === undefined || value === null) return "(not set)";
  if (typeof value === "boolean") return value ? "On" : "Off";
  if (typeof value === "number") return value === 0 && ZERO_MEANS[leaf] ? `0 (${ZERO_MEANS[leaf]})` : String(value);
  if (typeof value === "string") {
    if (value === "") return "(empty)";
    return `"${value.length > 120 ? `${value.slice(0, 119)}…` : value}"`;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return "(none)";
    return value
      .map((item) => (leaf === "paymentMethods" && typeof item === "string" && item in PAYMENT_METHOD_LABELS
        ? PAYMENT_METHOD_LABELS[item as PaymentMethod]
        : String(item)))
      .join(", ");
  }
  return JSON.stringify(value);
}

/**
 * One-line, human-readable audit note for a changed setting, e.g.
 * `Reservations · Payment window (hours): 24 → 48`. `key` may be a dotted path ("announcement.message").
 */
export function describeChange(section: PlatformSettingsSection | string, key: string, before: unknown, after: unknown): string {
  const labels = isPlatformSettingsSection(section) ? PLATFORM_SETTINGS_LABELS[section] : undefined;
  const sectionLabel = labels?.label ?? section;
  const keyLabel = labels?.keys[key] ?? key;
  return `${sectionLabel} · ${keyLabel}: ${formatSettingValue(key, before)} → ${formatSettingValue(key, after)}`;
}

/* ====================================================================================
 * Normalizing stored data (merge with defaults, drop invalid values)
 * ==================================================================================== */

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Date);
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

const warned = new Set<string>();
function warnOnce(message: string) {
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(message);
}

function normalizeSection(section: PlatformSettingsSection, raw: unknown): Record<string, unknown> {
  const defaults = DEFAULT_PLATFORM_SETTINGS[section] as unknown as Record<string, unknown>;
  const stored = isPlainObject(raw) ? raw : {};
  const shape = SECTION_SHAPES[section];
  const merged: Record<string, unknown> = {};

  for (const [key, fallback] of Object.entries(defaults)) {
    let candidate = stored[key];
    if (candidate === undefined) {
      merged[key] = clone(fallback);
      continue;
    }
    if (isPlainObject(fallback)) {
      const known = isPlainObject(candidate)
        ? Object.fromEntries(Object.entries(candidate).filter(([subKey]) => subKey in fallback))
        : {};
      candidate = { ...fallback, ...known };
    }
    const parsed = shape[key].safeParse(candidate);
    if (parsed.success) {
      merged[key] = parsed.data;
    } else {
      warnOnce(`Platform settings: ignoring the stored ${section}.${key} (${firstIssueMessage(parsed.error)}); using the default.`);
      merged[key] = clone(fallback);
    }
  }

  const whole = platformSettingsSectionSchemas[section].safeParse(merged);
  if (whole.success) return whole.data as Record<string, unknown>;
  warnOnce(`Platform settings: the stored ${section} values break a rule (${firstIssueMessage(whole.error)}); using the defaults for that section.`);
  return clone(defaults);
}

/** Merges stored settings data with the defaults, value by value; invalid or unknown values are dropped. */
export function normalizePlatformSettings(raw: unknown): PlatformSettings {
  const source = isPlainObject(raw) ? raw : {};
  const result: Record<string, unknown> = {};
  for (const section of PLATFORM_SETTINGS_SECTIONS) {
    result[section] = normalizeSection(section, source[section]);
  }
  return result as unknown as PlatformSettings;
}

// The defaults must satisfy their own schema; fail fast at startup (and in tests) if someone breaks that.
const defaultsCheck = platformSettingsSchema.safeParse(DEFAULT_PLATFORM_SETTINGS);
if (!defaultsCheck.success) {
  throw new Error(`DEFAULT_PLATFORM_SETTINGS break their own schema: ${firstIssueMessage(defaultsCheck.error)}`);
}

/* ====================================================================================
 * Cache + reads
 * ==================================================================================== */

export const PLATFORM_SETTINGS_CACHE_MS = 30_000;

interface CacheEntry {
  settings: PlatformSettings;
  loadedAt: number;
  updatedAt: Date | null;
  updatedByName: string | null;
}

let cache: CacheEntry | null = null;
let inflight: Promise<CacheEntry> | null = null;
let generation = 0;

function entryFromDoc(doc: { data?: unknown; updatedAt?: Date | null; updatedByName?: string | null } | null | undefined): CacheEntry {
  return {
    settings: normalizePlatformSettings(doc?.data),
    loadedAt: Date.now(),
    updatedAt: doc?.updatedAt ?? null,
    updatedByName: doc?.updatedByName ?? null,
  };
}

function loadEntry(): Promise<CacheEntry> {
  if (!inflight) {
    const startedAt = generation;
    const load: Promise<CacheEntry> = PlatformSetting.findOne({ key: PLATFORM_SETTINGS_KEY })
      .lean()
      .exec()
      .then((doc) => {
        const entry = entryFromDoc(doc);
        if (generation === startedAt) cache = entry;
        return entry;
      })
      .finally(() => {
        if (inflight === load) inflight = null;
      });
    inflight = load;
  }
  return inflight;
}

/** Forget the cached settings; the next read goes to the database. */
export function invalidatePlatformSettingsCache(): void {
  generation += 1;
  cache = null;
  inflight = null;
}

/**
 * Current settings, merged with the defaults. Cached in memory for 30 s per server instance.
 * Never throws: if the database read fails it logs and returns the last known settings (or the
 * defaults). Returns a fresh copy, so callers may modify it.
 */
export async function getPlatformSettings(): Promise<PlatformSettings> {
  if (cache && Date.now() - cache.loadedAt < PLATFORM_SETTINGS_CACHE_MS) return clone(cache.settings);
  try {
    return clone((await loadEntry()).settings);
  } catch (error) {
    console.error("Failed to load platform settings; using the last known values.", error);
    return clone(cache?.settings ?? DEFAULT_PLATFORM_SETTINGS);
  }
}

export interface PlatformSettingsRecord {
  settings: PlatformSettings;
  updatedAt: Date | null;
  updatedByName: string | null;
}

/** Fresh read for the super admin settings page (bypasses and refreshes the cache). Throws on DB errors. */
export async function getPlatformSettingsRecord(): Promise<PlatformSettingsRecord> {
  invalidatePlatformSettingsCache();
  const entry = await loadEntry();
  return { settings: clone(entry.settings), updatedAt: entry.updatedAt, updatedByName: entry.updatedByName };
}

/* ====================================================================================
 * Updates
 * ==================================================================================== */

/** Thrown by updatePlatformSettingsSection for invalid input. Map it to HTTP 400 `{ message, code }`. */
export class PlatformSettingsError extends Error {
  readonly status = 400 as const;
  readonly code = "INVALID_SETTINGS" as const;

  constructor(message: string) {
    super(message);
    this.name = "PlatformSettingsError";
  }
}

export interface SettingsActor {
  id?: string | mongoose.Types.ObjectId | null;
  /** Looked up from the account when omitted. */
  name?: string | null;
}

export interface PlatformSettingsUpdateResult {
  settings: PlatformSettings;
  /** One describeChange() line per changed key, in display order. Empty when nothing changed. */
  changes: string[];
  /** The changed keys, e.g. ["maxSuperAdmins"] or ["announcement.message"]. */
  changedKeys: string[];
}

function mergeSectionPatch(current: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
  const next: Record<string, unknown> = clone(current);
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    next[key] = isPlainObject(value) && isPlainObject(next[key]) ? { ...next[key], ...value } : value;
  }
  return next;
}

function sameValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function diffSection(
  section: PlatformSettingsSection,
  before: Record<string, unknown>,
  after: Record<string, unknown>
): { key: string; description: string }[] {
  const diffs: { key: string; description: string }[] = [];
  const defaults = DEFAULT_PLATFORM_SETTINGS[section] as unknown as Record<string, unknown>;
  for (const [key, fallback] of Object.entries(defaults)) {
    const left = before[key];
    const right = after[key];
    if (isPlainObject(fallback) && isPlainObject(left) && isPlainObject(right)) {
      for (const subKey of Object.keys(fallback)) {
        if (!sameValue(left[subKey], right[subKey])) {
          const path = `${key}.${subKey}`;
          diffs.push({ key: path, description: describeChange(section, path, left[subKey], right[subKey]) });
        }
      }
    } else if (!sameValue(left, right)) {
      diffs.push({ key, description: describeChange(section, key, left, right) });
    }
  }
  return diffs;
}

function toObjectId(value: unknown): mongoose.Types.ObjectId | undefined {
  if (value instanceof mongoose.Types.ObjectId) return value;
  if (typeof value === "string" && mongoose.isValidObjectId(value)) return new mongoose.Types.ObjectId(value);
  return undefined;
}

/**
 * Validates and saves one section. `values` may be partial (only the keys being changed; the nested
 * notifications.announcement object may be partial too); it is merged over the stored section and the
 * whole section is re-validated, including cross-field rules. Unknown keys are rejected.
 * Writes only that section (atomic `$set`), records updatedBy/updatedByName, refreshes the cache.
 * Does NOT write audit entries — the caller audits each line of `changes` (category "settings").
 * Throws PlatformSettingsError (400) on invalid input.
 */
export async function updatePlatformSettingsSection(
  section: PlatformSettingsSection,
  values: unknown,
  actor?: SettingsActor
): Promise<PlatformSettingsUpdateResult> {
  if (!isPlatformSettingsSection(section)) {
    throw new PlatformSettingsError(`Unknown settings section: ${String(section)}.`);
  }

  const patch = buildPatchSchema(section).safeParse(values);
  if (!patch.success) throw new PlatformSettingsError(firstIssueMessage(patch.error, "Check the settings and try again."));

  const doc = await PlatformSetting.findOne({ key: PLATFORM_SETTINGS_KEY }).lean();
  const current = normalizePlatformSettings(doc?.data);
  const currentSection = current[section] as unknown as Record<string, unknown>;
  const merged = mergeSectionPatch(currentSection, patch.data as Record<string, unknown>);

  const validated = platformSettingsSectionSchemas[section].safeParse(merged);
  if (!validated.success) {
    throw new PlatformSettingsError(firstIssueMessage(validated.error, "Check the settings and try again."));
  }
  const nextSection = validated.data as Record<string, unknown>;

  const diffs = diffSection(section, currentSection, nextSection);
  if (diffs.length === 0) return { settings: current, changes: [], changedKeys: [] };

  const actorId = toObjectId(actor?.id);
  let actorName = actor?.name?.trim() || undefined;
  if (!actorName && actorId) {
    const user = await User.findById(actorId).select("firstName lastName").lean();
    actorName = user ? `${user.firstName} ${user.lastName}`.trim() : undefined;
  }

  const $set: Record<string, unknown> = { [`data.${section}`]: nextSection };
  if (actorId) $set.updatedBy = actorId;
  if (actorName) $set.updatedByName = actorName;

  const updated = await PlatformSetting.findOneAndUpdate(
    { key: PLATFORM_SETTINGS_KEY },
    { $set },
    { upsert: true, returnDocument: "after" }
  ).lean();

  invalidatePlatformSettingsCache();
  const entry = entryFromDoc(updated);
  cache = entry;

  return {
    settings: clone(entry.settings),
    changes: diffs.map((diff) => diff.description),
    changedKeys: diffs.map((diff) => diff.key),
  };
}

/* ====================================================================================
 * Public view (GET /api/v1/settings/public, no auth)
 * ==================================================================================== */

export interface PublicPlatformSettings {
  branding: BrandingSettings;
  announcement: { enabled: false } | { enabled: true; message: string; tone: AnnouncementTone };
  /** Effective limits (after UPLOAD_HARD_CAP_MB) when the caller passes them. */
  uploads: UploadSettings;
  documentVerification: DocumentVerificationSettings;
  listingVerification: Pick<ListingVerificationSettings, "requirePhoto" | "minDescriptionLength" | "maxPanoramas" | "reReviewOnContentEdit">;
  /** Every reservation key is client-facing (tenant and owner screens). */
  reservations: ReservationSettings;
  notifications: { inAppAvailable: boolean; emailAvailable: boolean; pushAvailable: boolean };
  security: Pick<SecuritySettings, "minPasswordLength" | "adminMinPasswordLength">;
}

export interface PublicSettingsExtra {
  /** VAPID keys present (webPush.isPushConfigured()). */
  pushConfigured: boolean;
  /** GMAIL_USER and GMAIL_APP_PASSWORD present (mailer.isMailConfigured()). */
  emailConfigured: boolean;
  /** Upload limits after the UPLOAD_HARD_CAP_MB clamp (files.effectiveUploadLimits). Defaults to settings.uploads. */
  effectiveUploads?: UploadSettings;
}

/** The subset of settings anyone may read. Contains no secrets. */
export function toPublicPlatformSettings(settings: PlatformSettings, extra: PublicSettingsExtra): PublicPlatformSettings {
  const { announcement } = settings.notifications;
  return {
    branding: { ...settings.branding },
    announcement:
      announcement.enabled && announcement.message
        ? { enabled: true, message: announcement.message, tone: announcement.tone }
        : { enabled: false },
    uploads: { ...(extra.effectiveUploads ?? settings.uploads) },
    documentVerification: { ...settings.documentVerification },
    listingVerification: {
      requirePhoto: settings.listingVerification.requirePhoto,
      minDescriptionLength: settings.listingVerification.minDescriptionLength,
      maxPanoramas: settings.listingVerification.maxPanoramas,
      reReviewOnContentEdit: settings.listingVerification.reReviewOnContentEdit,
    },
    reservations: { ...settings.reservations, paymentMethods: [...settings.reservations.paymentMethods] },
    notifications: {
      inAppAvailable: settings.notifications.inAppEnabled,
      emailAvailable: settings.notifications.emailEnabled && extra.emailConfigured,
      pushAvailable: settings.notifications.pushEnabled && extra.pushConfigured,
    },
    security: {
      minPasswordLength: settings.security.minPasswordLength,
      adminMinPasswordLength: settings.security.adminMinPasswordLength,
    },
  };
}
