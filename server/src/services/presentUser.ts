import type { Request } from "express";
import { AVATAR_KEY_PATTERN, type UserRole, type UserStatus } from "../models/User";
import { effectivePermissions, type AdminPermission } from "./permissions";

/** Path prefix the avatars are served from (server.ts mounts it). */
export const AVATAR_ROUTE = "/api/v1/media/avatars";

/**
 * `${protocol}://${host}` of the incoming request — the same base the listing photo URLs use
 * ("trust proxy" is configured in server.ts). Empty string without a request or host.
 */
export function publicBaseUrl(req?: Request): string {
  const host = req?.get("host");
  return req && host ? `${req.protocol}://${host}` : "";
}

/**
 * Public URL of an avatar file: absolute when `req` is given, else the `/api/v1/media/avatars/<key>`
 * path. Undefined when there is no avatar or the key is not a valid avatar file name.
 */
export function avatarUrlFor(avatarKey?: string | null, req?: Request): string | undefined {
  if (!avatarKey || !AVATAR_KEY_PATTERN.test(avatarKey)) return undefined;
  return `${publicBaseUrl(req)}${AVATAR_ROUTE}/${avatarKey}`;
}

/** Any user document or lean user with these fields. */
export interface PresentableUser {
  _id: unknown;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string | null;
  defaultRole: UserRole;
  status: UserStatus;
  emailVerified?: boolean | null;
  createdAt?: Date | null;
  lastLoginAt?: Date | null;
  mustChangePassword?: boolean | null;
  avatarKey?: string | null;
  adminPermissions?: readonly string[] | null;
}

/** The `user` object every auth/profile response returns. Never contains hashes or tokens. */
export interface PresentedUser {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  role: UserRole;
  status: UserStatus;
  emailVerified: boolean;
  createdAt?: Date;
  lastLoginAt?: Date;
  mustChangePassword: boolean;
  avatarUrl?: string;
  permissions: AdminPermission[];
}

export function presentUser(user: PresentableUser, req?: Request): PresentedUser {
  return {
    id: String(user._id),
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    phone: user.phone ?? undefined,
    role: user.defaultRole,
    status: user.status,
    // Missing means verified (the schema default); only an explicit false blocks sign-in.
    emailVerified: user.emailVerified !== false,
    createdAt: user.createdAt ?? undefined,
    lastLoginAt: user.lastLoginAt ?? undefined,
    mustChangePassword: Boolean(user.mustChangePassword),
    avatarUrl: avatarUrlFor(user.avatarKey, req),
    permissions: effectivePermissions(user),
  };
}
