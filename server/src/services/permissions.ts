import type { UserRole } from "../models/User";

/**
 * Permissions a super admin can grant to an admin (SPEC §1.1, minus "audit.view": the audit
 * log is super-admin-only, SPEC §13.2). Super admins implicitly have every permission.
 */
export const ADMIN_PERMISSIONS = [
  "owners.verify",
  "listings.review",
  "users.manage",
  "payments.manage",
  "reports.view",
  "support.manage",
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

/**
 * Anything we can compute permissions for:
 * - a User document or lean user (`defaultRole`, `adminPermissions` — undefined means "all"),
 * - `req.auth` / a presented user (`role`, `permissions` — an already-effective list).
 */
export interface PermissionSubject {
  defaultRole?: UserRole | string | null;
  role?: UserRole | string | null;
  adminPermissions?: readonly string[] | null;
  permissions?: readonly string[] | null;
}

export function isAdminPermission(value: unknown): value is AdminPermission {
  return typeof value === "string" && (ADMIN_PERMISSIONS as readonly string[]).includes(value);
}

/** Keeps known permissions only, without duplicates, in the canonical ADMIN_PERMISSIONS order. */
export function normalizePermissions(values: unknown): AdminPermission[] {
  if (!Array.isArray(values)) return [];
  return ADMIN_PERMISSIONS.filter((permission) => values.includes(permission));
}

/**
 * superadmin ⇒ all; admin ⇒ stored `adminPermissions` (undefined/null ⇒ all, so legacy admins keep
 * full access; an empty array means none); every other role ⇒ [].
 */
export function effectivePermissions(subject: PermissionSubject | null | undefined): AdminPermission[] {
  if (!subject) return [];
  const role = subject.defaultRole ?? subject.role;
  if (role === "superadmin") return [...ADMIN_PERMISSIONS];
  if (role !== "admin") return [];
  const granted = subject.adminPermissions ?? subject.permissions;
  if (granted === undefined || granted === null) return [...ADMIN_PERMISSIONS];
  return normalizePermissions(granted);
}

export function hasPermission(subject: PermissionSubject | null | undefined, permission: AdminPermission): boolean {
  return effectivePermissions(subject).includes(permission);
}
