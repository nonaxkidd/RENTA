// Types and pure helpers shared by the admin dashboard pieces.
import { isGmail, isPhMobile } from "../../utils/contact";

export type StatusAction = "deactivate" | "reactivate" | "archive" | "restore";

/** GET /admin/users row. */
export interface AdminUser {
  _id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  defaultRole: string;
  status: string;
  createdAt: string;
  lastLoginAt?: string;
  mustChangePassword?: boolean;
}

export type BadgeTone = "success" | "warning" | "danger" | "neutral" | "info";

export const ACCOUNT_STATUSES = ["active", "pending", "suspended", "rejected", "archived"] as const;

export function isStaffRole(role: string): boolean {
  return role === "admin" || role === "superadmin";
}

export function accountStatusTone(status: string): BadgeTone {
  if (status === "active") return "success";
  if (status === "pending") return "warning";
  if (status === "suspended" || status === "rejected") return "danger";
  return "neutral";
}

/** i18n key for a known account status, else null (show the raw value). */
export function accountStatusKey(status: string): string | null {
  return (ACCOUNT_STATUSES as readonly string[]).includes(status) ? `common.accountStatus.${status}` : null;
}

/** i18n key for a known role, else null. */
export function roleKey(role: string): string | null {
  return ["tenant", "owner", "admin", "superadmin"].includes(role) ? `common.role.${role}` : null;
}

/** Status changes the server accepts from each status (adminController USER_ACTION_ALLOWED_FROM). */
export function statusActionsFor(status: string): StatusAction[] {
  if (status === "archived") return ["restore"];
  if (status === "suspended") return ["reactivate", "archive"];
  return ["deactivate", "archive"];
}

export function statusActionNeedsReason(action: StatusAction | ""): boolean {
  return action === "deactivate" || action === "archive";
}

/** i18n key of the first contact problem (Gmail for tenants/owners, PH mobile), or null. */
export function contactProblemKey(role: string, email: string, phone: string): string | null {
  const mail = email.trim();
  if (!isStaffRole(role) && !isGmail(mail)) return "admin.validation.gmail";
  if (isStaffRole(role) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) return "admin.validation.email";
  if (!isPhMobile(phone)) return "admin.validation.phone";
  return null;
}

/** Only http(s) links are rendered — never "javascript:". */
export function safeHref(url?: string): string | undefined {
  return url && /^https?:\/\//i.test(url) ? url : undefined;
}
