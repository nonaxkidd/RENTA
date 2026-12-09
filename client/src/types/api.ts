// Shared API response types (SPEC §2–§5 with the §13 overrides).
// Server enums mirror server/src/models/*. Dates arrive as ISO strings.
import type { AdminPermission, Role } from "../lib/auth";

export type { UserPreferences, PreferencesPatch } from "../preferences/types";
export type { AdminPermission, Role } from "../lib/auth";

export type AccountStatus = "pending" | "active" | "suspended" | "rejected" | "archived";

/* ----------------------------------------------------------------- Settings */

export type AnnouncementTone = "info" | "warning";

export interface PlatformBranding {
  platformName: string;
  tagline: string;
  /** "" when not configured — never invent contact details. */
  supportEmail: string;
  supportPhone: string;
}

export interface UploadLimits {
  listingPhotoMaxMB: number;
  documentMaxMB: number;
  panoramaMaxMB: number;
  tourCaptureMaxMB: number;
  avatarMaxMB: number;
}

export interface DocumentVerificationSettings {
  requireGovernmentId: boolean;
  requireProofOfAuthority: boolean;
  acceptPdf: boolean;
  allowResubmissionAfterRejection: boolean;
}

export interface ListingVerificationPublic {
  requirePhoto: boolean;
  minDescriptionLength: number;
  maxPanoramas: number;
}

export interface ListingVerificationSettings extends ListingVerificationPublic {
  requireVerifiedOwner: boolean;
  reReviewOnContentEdit: boolean;
}

/** Keys are defined by the server (DEFAULT_PLATFORM_SETTINGS.reservations in server/src/services/platformSettings.ts). */
export type ReservationSettings = Record<string, number | boolean | string>;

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

/** Full settings (GET /superadmin/settings). */
export interface PlatformSettings {
  branding: PlatformBranding;
  reservations: ReservationSettings;
  uploads: UploadLimits;
  listingVerification: ListingVerificationSettings;
  documentVerification: DocumentVerificationSettings;
  accountInactivity: AccountInactivitySettings;
  notifications: NotificationSettings;
  security: SecuritySettings;
}

export type PlatformSettingsSection = keyof PlatformSettings;

export interface PlatformSettingsResponse {
  settings: PlatformSettings;
  updatedAt?: string;
  updatedByName?: string;
}

/** GET /settings/public (no auth). */
export interface PublicPlatformSettings {
  branding: PlatformBranding;
  /** Only the `enabled` flag when no announcement is active. */
  announcement: { enabled: boolean; message?: string; tone?: AnnouncementTone };
  /** Effective limits (already clamped by UPLOAD_HARD_CAP_MB on Vercel). */
  uploads: UploadLimits;
  documentVerification: DocumentVerificationSettings;
  listingVerification: ListingVerificationPublic;
  /** Tenant-relevant subset; keys defined by the server. */
  reservations: ReservationSettings;
  notifications: { inAppAvailable: boolean; emailAvailable: boolean; pushAvailable: boolean };
  security: { minPasswordLength: number };
}

/* -------------------------------------------------------------------- Audit */

export type AuditTargetType = "owner" | "listing" | "user" | "payment" | "settings" | "session" | "support" | "system";
export type AuditCategory =
  | "account"
  | "admin_accounts"
  | "verification"
  | "listing"
  | "payment"
  | "security"
  | "settings"
  | "support"
  | "system";
export type AuditSeverity = "info" | "warning" | "critical";

export interface AuditEntry {
  _id: string;
  actorId?: string;
  actorName: string;
  actorRole?: string;
  action: string;
  targetType: AuditTargetType;
  targetId?: string;
  targetLabel: string;
  note?: string;
  /** Missing on entries written before categories existed. */
  category?: AuditCategory;
  /** Missing on older entries — treat as "info". */
  severity?: AuditSeverity;
  createdAt: string;
}

/** GET /admin/audit (super admins only, SPEC §13). */
export interface AuditResponse {
  entries: AuditEntry[];
  total: number;
  page: number;
  pages: number;
  /** Distinct values for the filter menus. */
  actions: string[];
  actors: Array<{ _id?: string; name: string } | string>;
  categories: string[];
}

/* ---------------------------------------------------------------- Security */

export interface SessionInfo {
  sid: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt?: string;
  ip?: string;
  userAgent?: string;
  current: boolean;
}

/** GET /superadmin/security/sessions rows. */
export interface AdminSessionInfo extends SessionInfo {
  user: { _id: string; name: string; email: string; role: Role };
}

export type LoginEventReason = "ok" | "bad_password" | "no_account" | "blocked" | "unverified";

export interface LoginEventInfo {
  _id: string;
  success: boolean;
  reason: LoginEventReason;
  ip?: string;
  userAgent?: string;
  createdAt: string;
  /** Present in the super admin security list. */
  email?: string;
  role?: string;
  userId?: string;
}

export type SuspiciousFlagType =
  | "repeated_failures"
  | "ip_spray"
  | "success_after_failures"
  | "admin_failed_logins"
  | "dormant_admin"
  | "many_sessions";

export interface SuspiciousFlag {
  id: string;
  type: SuspiciousFlagType;
  severity: AuditSeverity;
  title: string;
  detail: string;
  userId?: string;
  email?: string;
  ip?: string;
  count: number;
  lastSeenAt: string;
}

/* ----------------------------------------------------------------- Support */

export type SupportRequestType = "problem" | "question" | "account_deactivation" | "account_deletion";
export type SupportRequestStatus = "open" | "in_progress" | "resolved" | "declined";

export interface SupportRequestInfo {
  _id: string;
  userId: string;
  userRole: Role;
  userName: string;
  userEmail: string;
  type: SupportRequestType;
  subject: string;
  message: string;
  pageUrl?: string;
  userAgent?: string;
  status: SupportRequestStatus;
  resolutionNote?: string;
  handledBy?: string;
  handledByName?: string;
  handledAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface SupportRequestsResponse {
  requests: SupportRequestInfo[];
  total: number;
  page: number;
  pages: number;
  openCount: number;
}

/* ------------------------------------------------------------- Super admin */

export interface AdminAccountInfo {
  _id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  role: "admin" | "superadmin";
  status: AccountStatus;
  createdAt: string;
  lastLoginAt?: string;
  lastActiveAt?: string;
  mustChangePassword: boolean;
  permissions: AdminPermission[];
  activeSessions: number;
  failedLogins24h: number;
  actions30d: number;
  isSelf: boolean;
  /** Another super admin: only they can change their account. */
  protected: boolean;
}

export interface AdminAccountsResponse {
  accounts: AdminAccountInfo[];
  maxSuperAdmins: number;
  activeSuperAdmins: number;
}

export interface SuperAdminOverview {
  users: {
    tenants: number;
    owners: number;
    admins: number;
    superadmins: number;
    total: number;
    active: number;
    pending: number;
    deactivated: number;
    archived: number;
  };
  listings: { total: number; pending: number; approved: number; rejected: number; archived: number };
  reservations: { total: number; pending: number; confirmed: number; cancelled: number; rejected: number; expired: number };
  administration: {
    totalActions: number;
    actionsLast7Days: number;
    recentActivity: AuditEntry[];
    workload: { ownersAwaitingReview: number; listingsAwaitingApproval: number; openSupportRequests: number };
    adminAccounts: Array<{
      _id: string;
      name: string;
      email: string;
      role: "admin" | "superadmin";
      status: AccountStatus;
      lastLoginAt?: string;
      activeSessions: number;
      actions30d: number;
    }>;
  };
  security: { failedLoginsLast24h: number; activeSessions: number; flaggedCount: number };
}

/* ------------------------------------------------------------------ Owner */

export type RatingDistribution = Record<"1" | "2" | "3" | "4" | "5", number>;

export interface OwnerReviewItem {
  id: string;
  tenantName: string;
  rating: number;
  comment: string;
  createdAt: string;
}

/**
 * GET /reviews/mine (SPEC §13.5): the teammate's shape plus additive fields
 * (optional until the server adds them).
 */
export interface OwnerRatingsSummary {
  overall?: { average: number; count: number; distribution: RatingDistribution };
  listings: Array<{
    listingId: string;
    title: string;
    count: number;
    average: number;
    reviews: OwnerReviewItem[];
    distribution?: RatingDistribution;
    barangay?: string;
    verified?: boolean;
    available?: boolean;
    lastReviewAt?: string;
    reservationsTotal?: number;
    reservationsConfirmed?: number;
  }>;
}

/* ---------------------------------------------------------- Notifications */

export type NotificationKind =
  | "reservation_requested"
  | "reservation_approved"
  | "reservation_rejected"
  | "reservation_cancelled"
  | "payment_confirmed"
  | "owner_verified"
  | "owner_rejected"
  | "owner_revision_requested"
  | "listing_approved"
  | "listing_disapproved"
  | "listing_pending_review"
  | "listing_removed"
  | "account_security"
  | "account_status"
  | "system_announcement"
  | "support_update"
  | "support_new";

export interface NotificationItem {
  _id: string;
  /** Unknown kinds may appear from newer servers — fall back to the stored title. */
  kind: NotificationKind | (string & {});
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
}

export interface NotificationsResponse {
  notifications: NotificationItem[];
  unread: number;
}
