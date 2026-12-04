import type { Request } from "express";
import mongoose from "mongoose";
import { User, type UserRole, type UserStatus } from "../models/User";
import { recordAudit } from "./audit";

/**
 * Account-change guards shared by every endpoint that changes another account (admin users,
 * owner review suspend/reactivate, super admin account tools, security tools). Peer protection
 * and the last-super-admin rule live here so every endpoint enforces them the same way.
 */

export type AccountChange =
  | "edit"
  | "role"
  | "deactivate"
  | "reactivate"
  | "archive"
  | "restore"
  | "password"
  | "force_logout"
  | "require_password_change"
  | "permissions";

export interface GuardActor {
  id: string;
  role: UserRole;
}

export interface GuardTarget {
  _id: mongoose.Types.ObjectId | string;
  defaultRole: UserRole;
  status: UserStatus;
  firstName: string;
  lastName: string;
  email: string;
}

export type GuardCode =
  | "SELF_ACTION"
  | "PROTECTED_ACCOUNT"
  | "ADMIN_ONLY_SUPERADMIN"
  | "ROLE_NOT_ALLOWED"
  | "LAST_SUPERADMIN"
  | "ARCHIVED";

export type GuardResult =
  | { ok: true }
  | { ok: false; status: 400 | 403; code: GuardCode; message: string };

export interface GuardOptions {
  /** The requested role for change "role". */
  nextRole?: UserRole;
}

export function isPrivilegedRole(role: string | null | undefined): boolean {
  return role === "admin" || role === "superadmin";
}

/** Audit label for an account, e.g. "Ana Cruz (ana@gmail.com) — owner" (same format as the admin tools). */
export function accountLabel(target: Pick<GuardTarget, "firstName" | "lastName" | "email" | "defaultRole">): string {
  return `${target.firstName} ${target.lastName} (${target.email}) — ${target.defaultRole}`;
}

/** Active super admins, optionally not counting one account. */
export async function countActiveSuperadmins(excludeId?: mongoose.Types.ObjectId | string): Promise<number> {
  const filter: Record<string, unknown> = { defaultRole: "superadmin", status: "active" };
  if (excludeId !== undefined && mongoose.isValidObjectId(excludeId)) {
    filter._id = { $ne: new mongoose.Types.ObjectId(String(excludeId)) };
  }
  return User.countDocuments(filter);
}

/** Super admins that count toward security.maxSuperAdmins: every non-archived super admin. */
export async function countSuperadminsTowardCap(): Promise<number> {
  return User.countDocuments({ defaultRole: "superadmin", status: { $ne: "archived" } });
}

function blocked(status: 400 | 403, code: GuardCode, message: string): GuardResult {
  return { ok: false, status, code, message };
}

const SELF_MESSAGES: Partial<Record<AccountChange, string>> = {
  role: "You can't change your own role.",
  permissions: "You can't change your own permissions.",
  force_logout: "You can't force your own account to sign out here. Use “Sign out other devices” in your settings.",
  require_password_change: "You can't require a password change on your own account. Change your password in your settings.",
};

/**
 * Pure rule check (no audit). Rules, in order:
 * 1. archived target and change ≠ restore → ARCHIVED (400)
 * 2. self + deactivate/archive → SELF_ACTION (403)
 * 3. self + role/permissions/force_logout/require_password_change → SELF_ACTION (403)
 *    (a super admin steps down through its own endpoint)
 * 3b. actor is not staff and the target is someone else → PROTECTED_ACCOUNT (403) (defensive)
 * 4. super admin acting on another super admin → PROTECTED_ACCOUNT (403)
 * 5. admin acting on an admin/super admin (other than editing/changing the password of self) → ADMIN_ONLY_SUPERADMIN (403)
 * 6. admin assigning an admin/super admin role → ROLE_NOT_ALLOWED (403)
 * 7. no account can be promoted to Super Admin; RENTA has one root Super Admin
 * 8. the change would remove the last active super admin → LAST_SUPERADMIN (400)
 */
export async function checkAccountChange(
  actor: GuardActor,
  target: GuardTarget,
  change: AccountChange,
  opts: GuardOptions = {}
): Promise<GuardResult> {
  const self = String(target._id) === String(actor.id);
  const actorIsSuperadmin = actor.role === "superadmin";
  const actorIsAdmin = actor.role === "admin";
  const targetPrivileged = isPrivilegedRole(target.defaultRole);
  const { nextRole } = opts;

  // 1
  if (target.status === "archived" && change !== "restore") {
    return blocked(400, "ARCHIVED", "Restore this account before changing it.");
  }

  // 2
  if (self && (change === "deactivate" || change === "archive")) {
    return blocked(403, "SELF_ACTION", "You can't deactivate or archive your own account.");
  }

  // 3
  if (self && SELF_MESSAGES[change]) {
    return blocked(403, "SELF_ACTION", SELF_MESSAGES[change]!);
  }

  // 3b
  if (!self && !actorIsSuperadmin && !actorIsAdmin) {
    return blocked(403, "PROTECTED_ACCOUNT", "You don't have permission to change this account.");
  }

  // 4
  if (actorIsSuperadmin && target.defaultRole === "superadmin" && !self) {
    return blocked(403, "PROTECTED_ACCOUNT", "Super admin accounts can only be changed by their owner.");
  }

  // 5
  if (actorIsAdmin && targetPrivileged && !(self && (change === "edit" || change === "password"))) {
    return blocked(403, "ADMIN_ONLY_SUPERADMIN", "Only a super admin can manage an administrator account.");
  }

  // 6
  if (actorIsAdmin && change === "role" && isPrivilegedRole(nextRole)) {
    return blocked(403, "ROLE_NOT_ALLOWED", "Only the root Super Admin can assign administrator roles.");
  }

  // RENTA intentionally provisions exactly one root Super Admin from the server console.
  if (change === "role" && nextRole === "superadmin") {
    return blocked(403, "ROLE_NOT_ALLOWED", "RENTA has one root Super Admin. Another account cannot be promoted.");
  }

  // 8
  const removesSuperadmin =
    target.defaultRole === "superadmin" &&
    target.status === "active" &&
    (change === "deactivate" || change === "archive" || (change === "role" && nextRole !== "superadmin"));
  if (removesSuperadmin && (await countActiveSuperadmins(target._id)) === 0) {
    return blocked(400, "LAST_SUPERADMIN", "This is the last active super admin.");
  }

  return { ok: true };
}

/**
 * checkAccountChange() for the signed-in actor (`req.auth`); a blocked attempt is written to the
 * audit log ("Blocked account change", severity warning, category admin_accounts for staff targets,
 * account otherwise). Respond with `res.status(result.status).json({ message, code })`.
 */
export async function guardAccountChange(
  req: Request,
  target: GuardTarget,
  change: AccountChange,
  opts: GuardOptions = {}
): Promise<GuardResult> {
  const auth = req.auth;
  const result: GuardResult = auth
    ? await checkAccountChange({ id: auth.userId, role: auth.role }, target, change, opts)
    : blocked(403, "PROTECTED_ACCOUNT", "Authentication required.");

  if (!result.ok) {
    await recordAudit({
      req,
      action: "Blocked account change",
      targetType: "user",
      targetId: String(target._id),
      targetLabel: accountLabel(target),
      note: `${result.message} (attempted: ${change}${opts.nextRole ? ` → ${opts.nextRole}` : ""})`,
      category: isPrivilegedRole(target.defaultRole) ? "admin_accounts" : "account",
      severity: "warning",
    });
  }
  return result;
}
