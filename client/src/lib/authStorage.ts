// Storage-only auth helpers (no network). Import from "lib/auth" in app code;
// this module exists so services/api.ts can use them without an import cycle.

export type Role = "tenant" | "owner" | "admin" | "superadmin";
export const ROLES: readonly Role[] = ["tenant", "owner", "admin", "superadmin"];

/** Admin permissions a super admin can grant (SPEC §1.1; audit.view removed per §13). */
export const ADMIN_PERMISSIONS = [
  "owners.verify",
  "listings.review",
  "users.manage",
  "payments.manage",
  "reports.view",
  "support.manage",
] as const;
export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

export interface StoredUser {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  role: Role;
  /** active | pending | suspended | rejected | archived */
  status: string;
  emailVerified?: boolean;
  createdAt?: string;
  lastLoginAt?: string;
  mustChangePassword?: boolean;
  avatarUrl?: string;
  /** Effective admin permissions (super admins: all). Undefined on legacy cached users. */
  permissions?: string[];
}

export const TOKEN_KEY = "renta_token";
export const USER_KEY = "renta_user";
/** Tenant compare tray (sessionStorage); cleared on sign-out so the next user starts empty. */
export const COMPARE_KEY = "renta_compare";
export const AUTH_CHANGED_EVENT = "renta-auth-changed";

export type AuthChangeReason = "session" | "user" | "signed-out";
export interface AuthChangeDetail {
  reason: AuthChangeReason;
}

type Dict = Record<string, unknown>;

function isRecord(value: unknown): value is Dict {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readItem(storage: Storage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function writeItem(storage: Storage, key: string, value: string): void {
  try {
    storage.setItem(key, value);
  } catch {
    // Storage blocked or full; the in-memory app keeps working for this page view.
  }
}

function removeItem(storage: Storage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    // Ignore blocked storage.
  }
}

function notifyAuthChanged(reason: AuthChangeReason): void {
  window.dispatchEvent(new CustomEvent<AuthChangeDetail>(AUTH_CHANGED_EVENT, { detail: { reason } }));
}

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function optionalText(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function optionalBool(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

/**
 * Normalizes a user from the server (login, GET /auth/me) or from storage.
 * Returns null without a valid role. Unknown extra fields are kept.
 */
export function toStoredUser(value: unknown): StoredUser | null {
  if (!isRecord(value) || !isRole(value.role)) return null;
  return {
    ...value,
    id: text(value.id) || text(value._id),
    firstName: text(value.firstName),
    lastName: text(value.lastName),
    email: text(value.email),
    phone: optionalText(value.phone),
    role: value.role,
    status: text(value.status) || "active",
    emailVerified: optionalBool(value.emailVerified),
    createdAt: optionalText(value.createdAt),
    lastLoginAt: optionalText(value.lastLoginAt),
    mustChangePassword: optionalBool(value.mustChangePassword),
    avatarUrl: optionalText(value.avatarUrl),
    permissions: Array.isArray(value.permissions)
      ? value.permissions.filter((permission): permission is string => typeof permission === "string")
      : undefined,
  };
}

/** Guarded JSON.parse of a stored user: corrupt or foreign data yields null instead of throwing. */
export function parseStoredUser(raw: string | null): StoredUser | null {
  if (!raw) return null;
  try {
    return toStoredUser(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function getToken(): string | null {
  return readItem(localStorage, TOKEN_KEY) || null;
}

/** Raw stored user JSON (for change detection). */
export function readStoredUserRaw(): string | null {
  return readItem(localStorage, USER_KEY);
}

export function getStoredUser(): StoredUser | null {
  return parseStoredUser(readStoredUserRaw());
}

/** Replaces the cached user (profile edits, avatar, status sync) and notifies listeners. */
export function setStoredUser(user: StoredUser): void {
  writeItem(localStorage, USER_KEY, JSON.stringify(user));
  notifyAuthChanged("user");
}

/** Stores a new session after sign-in (login, OTP verification) and notifies listeners. */
export function setSession(token: string, user: StoredUser): void {
  writeItem(localStorage, TOKEN_KEY, token);
  writeItem(localStorage, USER_KEY, JSON.stringify(user));
  notifyAuthChanged("session");
}

/** Removes the session locally (no server call): token, user and the compare tray. */
export function clearAuth(): void {
  removeItem(localStorage, TOKEN_KEY);
  removeItem(localStorage, USER_KEY);
  removeItem(sessionStorage, COMPARE_KEY);
  removeItem(localStorage, COMPARE_KEY);
  notifyAuthChanged("signed-out");
}

export function homeForRole(role?: string | null): string {
  if (role === "owner") return "/owner";
  if (role === "tenant") return "/tenant";
  if (role === "superadmin") return "/superadmin";
  if (role === "admin") return "/admin";
  return "/";
}

/** Super admins have every permission; admins without a list (legacy) have all; others none. */
export function hasPermission(
  user: Pick<StoredUser, "role" | "permissions"> | null | undefined,
  permission: AdminPermission,
): boolean {
  if (!user) return false;
  if (user.role === "superadmin") return true;
  if (user.role !== "admin") return false;
  return user.permissions === undefined || user.permissions.includes(permission);
}
