// Handlers for /api/v1/superadmin (SPEC §4.4, §5.3). Every route is behind authenticate + requireSuperadmin.
import { Request, Response } from "express";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { z } from "zod";
import { User, USER_ROLES, type UserRole } from "../models/User";
import { AuditLog, type AuditCategory, type AuditSeverity } from "../models/AuditLog";
import { Listing } from "../models/Listing";
import { Reservation } from "../models/Reservation";
import { LoginEvent, LOGIN_EVENT_REASONS } from "../models/LoginEvent";
import { Session, SESSION_ID_PATTERN } from "../models/Session";
import { SupportRequest, UNRESOLVED_SUPPORT_STATUSES } from "../models/SupportRequest";
import { emailSchema, phoneSchema } from "../utils/contact";
import { requireObjectId, routeParam } from "../utils/params";
import { firstIssueMessage } from "../utils/validation";
import { recordAudit } from "../services/audit";
import { notify } from "../services/notify";
import { revokeAllSessions, revokeSession } from "../services/sessions";
import { presentUser } from "../services/presentUser";
import { ADMIN_PERMISSIONS, effectivePermissions, normalizePermissions } from "../services/permissions";
import {
  accountLabel,
  countActiveSuperadmins,
  guardAccountChange,
  isPrivilegedRole,
  type GuardResult,
  type GuardTarget,
} from "../services/accountGuards";
import {
  getPlatformSettings,
  getPlatformSettingsRecord,
  isPlatformSettingsSection,
  PlatformSettingsError,
  PLATFORM_SETTINGS_LABELS,
  SETTINGS_SECTIONS_REQUIRING_PASSWORD,
  updatePlatformSettingsSection,
  type PlatformSettings,
} from "../services/platformSettings";
import {
  countLiveSessions,
  countLiveSessionsByUser,
  detectSuspiciousActivity,
  liveSessionStages,
  STAFF_ROLES,
} from "../services/securityInsights";

/* ====================================================================================
 * Helpers
 * ==================================================================================== */

const DAY = 24 * 3600_000;
const STAFF_FIELDS = "firstName lastName email phone defaultRole status createdAt lastLoginAt lastActiveAt mustChangePassword adminPermissions";
const PROTECTED_MESSAGE = "Super admin accounts can only be changed by their owner.";
const MAX_PASSWORD_LENGTH = 72;

type StatusAction = "deactivate" | "reactivate" | "archive" | "restore";

const STATUS_ALLOWED_FROM: Record<StatusAction, string[]> = {
  deactivate: ["active", "pending", "rejected"],
  reactivate: ["suspended"],
  archive: ["active", "pending", "rejected", "suspended"],
  restore: ["archived"],
};

const STATUS_AUDIT: Record<StatusAction, { action: string; severity: AuditSeverity; title: string; body: string }> = {
  deactivate: { action: "Deactivated administrator account", severity: "warning", title: "Account deactivated", body: "A super admin deactivated your administrator account." },
  reactivate: { action: "Reactivated administrator account", severity: "info", title: "Account reactivated", body: "A super admin reactivated your administrator account." },
  archive: { action: "Archived administrator account", severity: "warning", title: "Account archived", body: "A super admin archived your administrator account." },
  restore: { action: "Restored administrator account", severity: "info", title: "Account restored", body: "A super admin restored your administrator account." },
};

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function queryString(value: unknown, max = 100): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  return typeof raw === "string" && raw.trim() ? raw.trim().slice(0, max) : undefined;
}

function pagination(req: Request, defaultLimit: number, maxLimit = 100) {
  const page = Math.max(1, Math.min(10_000, Math.floor(Number(queryString(req.query.page)) || 1)));
  const limit = Math.max(1, Math.min(maxLimit, Math.floor(Number(queryString(req.query.limit)) || defaultLimit)));
  return { page, limit, skip: (page - 1) * limit };
}

/** "YYYY-MM-DD" = that day (server time, like the audit filters); anything else is parsed as a date-time. */
function parseDateBound(value: string | undefined, end: boolean): Date | undefined {
  if (!value) return undefined;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T${end ? "23:59:59.999" : "00:00:00"}`) : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function actorId(req: Request): string {
  return req.auth!.userId;
}

const actorPasswordSchema = z.string({ error: "Confirm with your password." }).min(1, "Confirm with your password.").max(200);

/** Checks the signed-in super admin's password; sends 403 INVALID_PASSWORD and resolves false when wrong. */
async function confirmActorPassword(req: Request, res: Response, password: string): Promise<boolean> {
  const actor = await User.findById(actorId(req)).select("+passwordHash");
  if (actor && (await bcrypt.compare(password, actor.passwordHash))) return true;
  res.status(403).json({ message: "Your password is incorrect.", code: "INVALID_PASSWORD" });
  return false;
}

function sendGuard(res: Response, result: Exclude<GuardResult, { ok: true }>) {
  return res.status(result.status).json({ message: result.message, code: result.code });
}

function badRequest(res: Response, error: z.ZodError) {
  return res.status(400).json({ message: firstIssueMessage(error), code: "INVALID_INPUT" });
}

async function denyProtected(req: Request, res: Response, target: GuardTarget, attempted: string) {
  await recordAudit({
    req,
    action: "Blocked account change",
    targetType: "user",
    targetId: String(target._id),
    targetLabel: accountLabel(target),
    note: `${PROTECTED_MESSAGE} (attempted: ${attempted})`,
    category: "admin_accounts",
    severity: "warning",
  });
  return res.status(403).json({ message: PROTECTED_MESSAGE, code: "PROTECTED_ACCOUNT" });
}

function passwordLengthError(password: string, min: number): string | null {
  if (password.length < min) return `Use at least ${min} characters for the password.`;
  if (password.length > MAX_PASSWORD_LENGTH) return `Use at most ${MAX_PASSWORD_LENGTH} characters for the password.`;
  return null;
}

/** Loads an admin or super admin account by the :id route param; sends 404 when there is none. */
async function loadStaffTarget(req: Request, res: Response) {
  const id = requireObjectId(req, res, "id");
  if (!id) return null;
  const target = await User.findOne({ _id: id, defaultRole: { $in: STAFF_ROLES } });
  if (!target) {
    res.status(404).json({ message: "Administrator account not found." });
    return null;
  }
  if (target.defaultRole === "superadmin") {
    res.status(403).json({ message: "The root Super Admin account is not managed through administrator account controls." });
    return null;
  }
  return target;
}

interface StaffLike {
  _id: mongoose.Types.ObjectId;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  defaultRole: UserRole;
  status: string;
  createdAt?: Date;
  lastLoginAt?: Date;
  lastActiveAt?: Date;
  mustChangePassword?: boolean;
  adminPermissions?: readonly string[] | null;
}

interface StaffActivity {
  activeSessions: number;
  failedLogins24h: number;
  actions30d: number;
}

/** Live sessions, failed sign-ins (24 h) and audit actions (30 d) per staff account — three aggregations. */
async function staffActivity(users: StaffLike[], settings: PlatformSettings, now = new Date()): Promise<Map<string, StaffActivity>> {
  const result = new Map<string, StaffActivity>(users.map((user) => [String(user._id), { activeSessions: 0, failedLogins24h: 0, actions30d: 0 }]));
  if (users.length === 0) return result;
  const ids = users.map((user) => user._id);
  const byEmail = new Map(users.map((user) => [user.email.toLowerCase(), String(user._id)]));

  const [sessions, failures, actions] = await Promise.all([
    countLiveSessionsByUser(ids, settings, now, "staff"),
    LoginEvent.aggregate<{ _id: { userId?: mongoose.Types.ObjectId; email: string }; count: number }>([
      {
        $match: {
          success: false,
          createdAt: { $gte: new Date(now.getTime() - DAY) },
          $or: [{ userId: { $in: ids } }, { email: { $in: [...byEmail.keys()] } }],
        },
      },
      { $group: { _id: { userId: "$userId", email: "$email" }, count: { $sum: 1 } } },
    ]),
    AuditLog.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
      { $match: { actorId: { $in: ids }, createdAt: { $gte: new Date(now.getTime() - 30 * DAY) } } },
      { $group: { _id: "$actorId", count: { $sum: 1 } } },
    ]),
  ]);

  for (const [id, count] of sessions) {
    const entry = result.get(id);
    if (entry) entry.activeSessions = count;
  }
  for (const row of failures) {
    const fromId = row._id.userId ? String(row._id.userId) : undefined;
    const id = fromId && result.has(fromId) ? fromId : byEmail.get(row._id.email);
    const entry = id ? result.get(id) : undefined;
    if (entry) entry.failedLogins24h += row.count;
  }
  for (const row of actions) {
    const entry = result.get(String(row._id));
    if (entry) entry.actions30d = row.count;
  }
  return result;
}

function presentAccount(user: StaffLike, activity: StaffActivity | undefined, selfId: string) {
  const isSelf = String(user._id) === selfId;
  return {
    _id: String(user._id),
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    phone: user.phone,
    role: user.defaultRole,
    status: user.status,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
    lastActiveAt: user.lastActiveAt,
    mustChangePassword: Boolean(user.mustChangePassword),
    permissions: effectivePermissions(user),
    activeSessions: activity?.activeSessions ?? 0,
    failedLogins24h: activity?.failedLogins24h ?? 0,
    actions30d: activity?.actions30d ?? 0,
    isSelf,
    protected: user.defaultRole === "superadmin" && !isSelf,
  };
}

async function presentOneAccount(req: Request, userId: mongoose.Types.ObjectId | string) {
  const user = await User.findById(userId).select(STAFF_FIELDS).lean<StaffLike>();
  if (!user) return undefined;
  const activity = await staffActivity([user], await getPlatformSettings());
  return presentAccount(user, activity.get(String(user._id)), actorId(req));
}

/* ====================================================================================
 * GET /superadmin/overview (SPEC §5.3)
 * ==================================================================================== */

export async function getOverview(_req: Request, res: Response) {
  try {
    const now = new Date();
    const settings = await getPlatformSettings();

    const [userRows, listingRows, reservationRows, totalActions, actionsLast7Days, recentActivity, ownersAwaitingReview, openSupportRequests, failedLoginsLast24h, activeSessions, flags, staff] =
      await Promise.all([
        User.aggregate<{ _id: { role: string; status: string }; count: number }>([
          { $group: { _id: { role: "$defaultRole", status: "$status" }, count: { $sum: 1 } } },
        ]),
        Listing.aggregate<{ _id: { archived: boolean; verified: boolean; hasNote: boolean }; count: number }>([
          {
            $group: {
              _id: {
                archived: { $ne: [{ $ifNull: ["$archivedAt", null] }, null] },
                verified: { $eq: ["$verified", true] },
                hasNote: { $gt: [{ $strLenCP: { $ifNull: ["$reviewNote", ""] } }, 0] },
              },
              count: { $sum: 1 },
            },
          },
        ]),
        Reservation.aggregate<{ _id: string; count: number }>([{ $group: { _id: "$queueStatus", count: { $sum: 1 } } }]),
        AuditLog.countDocuments(),
        AuditLog.countDocuments({ createdAt: { $gte: new Date(now.getTime() - 7 * DAY) } }),
        AuditLog.find().sort({ createdAt: -1 }).limit(10).lean(),
        User.countDocuments({
          defaultRole: "owner",
          status: "pending",
          "verification.revisionRequested": { $ne: true },
          $and: [
            { $or: [{ "verification.idDocumentKey": { $nin: [null, ""] } }, { "verification.idDocumentUrl": { $nin: [null, ""] } }] },
            { $or: [{ "verification.authorityDocumentKey": { $nin: [null, ""] } }, { "verification.authorityDocumentUrl": { $nin: [null, ""] } }] },
          ],
        }),
        SupportRequest.countDocuments({ status: { $in: UNRESOLVED_SUPPORT_STATUSES } }),
        LoginEvent.countDocuments({ success: false, createdAt: { $gte: new Date(now.getTime() - DAY) } }),
        countLiveSessions(settings, now),
        detectSuspiciousActivity(now, settings),
        User.find({ defaultRole: { $in: STAFF_ROLES }, status: { $ne: "archived" } })
          .select(STAFF_FIELDS)
          .sort({ defaultRole: -1, createdAt: 1 })
          .lean<StaffLike[]>(),
      ]);

    const users = { tenants: 0, owners: 0, admins: 0, superadmins: 0, total: 0, active: 0, pending: 0, deactivated: 0, rejected: 0, archived: 0 };
    const roleKey: Record<string, "tenants" | "owners" | "admins" | "superadmins"> = { tenant: "tenants", owner: "owners", admin: "admins", superadmin: "superadmins" };
    for (const row of userRows) {
      if (row._id.status === "archived") {
        users.archived += row.count;
        continue;
      }
      const key = roleKey[row._id.role];
      if (key) users[key] += row.count;
      users.total += row.count;
      if (row._id.status === "active") users.active += row.count;
      else if (row._id.status === "pending") users.pending += row.count;
      else if (row._id.status === "suspended") users.deactivated += row.count;
      else if (row._id.status === "rejected") users.rejected += row.count;
    }

    const listings = { total: 0, pending: 0, approved: 0, rejected: 0, archived: 0 };
    for (const row of listingRows) {
      if (row._id.archived) {
        listings.archived += row.count;
        continue;
      }
      listings.total += row.count;
      if (row._id.verified) listings.approved += row.count;
      else if (row._id.hasNote) listings.rejected += row.count;
      else listings.pending += row.count;
    }

    const reservations = { total: 0, pending: 0, confirmed: 0, cancelled: 0, rejected: 0, expired: 0 };
    for (const row of reservationRows) {
      reservations.total += row.count;
      if (row._id === "queued" || row._id === "payment_pending") reservations.pending += row.count;
      else if (row._id === "confirmed") reservations.confirmed += row.count;
      else if (row._id === "cancelled" || row._id === "conflict") reservations.cancelled += row.count;
      else if (row._id === "rejected") reservations.rejected += row.count;
      else if (row._id === "expired") reservations.expired += row.count;
    }

    const activity = await staffActivity(staff, settings, now);

    res.json({
      users,
      listings,
      reservations,
      administration: {
        totalActions,
        actionsLast7Days,
        recentActivity,
        workload: { ownersAwaitingReview, listingsAwaitingApproval: listings.pending, openSupportRequests },
        adminAccounts: staff.map((user) => {
          const stats = activity.get(String(user._id));
          return {
            _id: String(user._id),
            name: `${user.firstName} ${user.lastName}`.trim(),
            email: user.email,
            role: user.defaultRole,
            status: user.status,
            lastLoginAt: user.lastLoginAt,
            activeSessions: stats?.activeSessions ?? 0,
            actions30d: stats?.actions30d ?? 0,
          };
        }),
      },
      security: { failedLoginsLast24h, activeSessions, flaggedCount: flags.length },
    });
  } catch (error) {
    console.error("Failed to build the super admin overview:", error);
    res.status(500).json({ message: "Failed to load the overview." });
  }
}

/* ====================================================================================
 * Admin accounts
 * ==================================================================================== */

export async function listAdmins(req: Request, res: Response) {
  try {
    const settings = await getPlatformSettings();
    const users = await User.find({ defaultRole: { $in: STAFF_ROLES } })
      .select(STAFF_FIELDS)
      .sort({ defaultRole: -1, createdAt: 1 })
      .limit(500)
      .lean<StaffLike[]>();
    const [activity, activeSuperAdmins] = await Promise.all([staffActivity(users, settings), countActiveSuperadmins()]);
    res.json({
      accounts: users.map((user) => presentAccount(user, activity.get(String(user._id)), actorId(req))),
      maxSuperAdmins: settings.security.maxSuperAdmins,
      activeSuperAdmins,
    });
  } catch (error) {
    console.error("Failed to list administrator accounts:", error);
    res.status(500).json({ message: "Failed to load administrator accounts." });
  }
}

const nameSchema = (label: string) => z.string({ error: `${label} is required.` }).trim().min(1, `${label} is required.`).max(60, `${label} is too long.`);
const permissionsSchema = z
  .array(z.enum(ADMIN_PERMISSIONS, { error: "Choose permissions from the list." }), { error: "Permissions must be a list." })
  .max(ADMIN_PERMISSIONS.length * 2);

const createAdminSchema = z.object({
  firstName: nameSchema("First name"),
  lastName: nameSchema("Last name"),
  email: emailSchema,
  phone: phoneSchema,
  role: z.literal("admin", { error: "The Super Admin console can only create administrator accounts." }),
  password: z.string({ error: "Enter a password." }),
  permissions: permissionsSchema.optional(),
  requirePasswordChange: z.boolean({ error: "Require password change must be on or off." }).optional(),
  actorPassword: actorPasswordSchema,
});

/** POST /superadmin/admins */
export async function createAdmin(req: Request, res: Response) {
  try {
    const parsed = createAdminSchema.safeParse(req.body);
    if (!parsed.success) return badRequest(res, parsed.error);
    const input = parsed.data;
    const settings = await getPlatformSettings();

    const lengthError = passwordLengthError(input.password, settings.security.adminMinPasswordLength);
    if (lengthError) return res.status(400).json({ message: lengthError, code: "INVALID_INPUT" });
    if (!(await confirmActorPassword(req, res, input.actorPassword))) return;

    if (await User.exists({ email: input.email })) {
      return res.status(409).json({ message: "An account with this email already exists.", code: "EMAIL_IN_USE" });
    }
    const created = await User.create({
      firstName: input.firstName,
      lastName: input.lastName,
      email: input.email,
      phone: input.phone,
      passwordHash: await bcrypt.hash(input.password, 12),
      defaultRole: "admin",
      emailVerified: true,
      status: "active",
      mustChangePassword: input.requirePasswordChange ?? settings.security.requirePasswordChangeOnFirstLogin,
      adminPermissions: input.permissions ? normalizePermissions(input.permissions) : undefined,
      createdBy: new mongoose.Types.ObjectId(actorId(req)),
    });

    await recordAudit({
      req,
      action: "Created administrator account",
      targetType: "user",
      targetId: created._id,
      targetLabel: accountLabel(created),
      note: `Permissions: ${effectivePermissions(created).join(", ") || "none"}`,
      category: "admin_accounts",
      severity: "warning",
    });

    res.status(201).json({ message: "Account created.", account: await presentOneAccount(req, created._id) });
  } catch (error) {
    if ((error as { code?: number })?.code === 11000) {
      return res.status(409).json({ message: "An account with this email already exists.", code: "EMAIL_IN_USE" });
    }
    console.error("Failed to create administrator account:", error);
    res.status(500).json({ message: "Failed to create the account." });
  }
}

const updateAdminSchema = z.object({
  firstName: nameSchema("First name"),
  lastName: nameSchema("Last name"),
  email: emailSchema,
  phone: phoneSchema,
  permissions: permissionsSchema.optional(),
});

/** PATCH /superadmin/admins/:id — admin targets only (super admins edit themselves through /auth/me). */
export async function updateAdmin(req: Request, res: Response) {
  try {
    const target = await loadStaffTarget(req, res);
    if (!target) return;
    const parsed = updateAdminSchema.safeParse(req.body);
    if (!parsed.success) return badRequest(res, parsed.error);
    const { firstName, lastName, email, phone, permissions } = parsed.data;

    if (target.defaultRole === "superadmin" && String(target._id) === actorId(req)) {
      return res.status(403).json({ message: "Change your own details from My profile.", code: "PROTECTED_ACCOUNT" });
    }
    const guard = await guardAccountChange(req, target, "edit");
    if (!guard.ok) return sendGuard(res, guard);

    const before = effectivePermissions(target);
    const nextPermissions = permissions ? normalizePermissions(permissions) : undefined;
    const permissionsChanged = nextPermissions !== undefined && nextPermissions.join(",") !== before.join(",");
    if (permissionsChanged) {
      const permissionGuard = await guardAccountChange(req, target, "permissions");
      if (!permissionGuard.ok) return sendGuard(res, permissionGuard);
    }

    if (email !== target.email && (await User.exists({ email, _id: { $ne: target._id } }))) {
      return res.status(409).json({ message: "Another account already uses this email.", code: "EMAIL_IN_USE" });
    }

    const changes: string[] = [];
    if (firstName !== target.firstName || lastName !== target.lastName) {
      changes.push(`Name: ${target.firstName} ${target.lastName} → ${firstName} ${lastName}`);
    }
    if (email !== target.email) changes.push(`Email: ${target.email} → ${email}`);
    if (phone !== (target.phone ?? "")) changes.push("Contact number updated");
    if (permissionsChanged) changes.push(`Permissions: ${before.join(", ") || "none"} → ${nextPermissions!.join(", ") || "none"}`);

    if (changes.length === 0) {
      return res.json({ message: "Nothing to change.", account: await presentOneAccount(req, target._id) });
    }

    target.firstName = firstName;
    target.lastName = lastName;
    target.email = email;
    target.phone = phone;
    if (permissionsChanged) target.adminPermissions = nextPermissions;
    await target.save();

    await recordAudit({
      req,
      action: "Edited administrator account",
      targetType: "user",
      targetId: target._id,
      targetLabel: accountLabel(target),
      note: changes.join("; "),
      category: "admin_accounts",
      severity: permissionsChanged ? "warning" : "info",
    });

    res.json({ message: "Account updated.", account: await presentOneAccount(req, target._id) });
  } catch (error) {
    if ((error as { code?: number })?.code === 11000) {
      return res.status(409).json({ message: "Another account already uses this email.", code: "EMAIL_IN_USE" });
    }
    console.error("Failed to update administrator account:", error);
    res.status(500).json({ message: "Failed to update the account." });
  }
}

const statusSchema = z.object({
  action: z.enum(["deactivate", "reactivate", "archive", "restore"], { error: "Choose deactivate, reactivate, archive or restore." }),
  note: z.string().trim().max(500, "The reason can be at most 500 characters.").optional(),
  actorPassword: actorPasswordSchema,
});

/** PATCH /superadmin/admins/:id/status */
export async function setAdminStatus(req: Request, res: Response) {
  try {
    const target = await loadStaffTarget(req, res);
    if (!target) return;
    const parsed = statusSchema.safeParse(req.body);
    if (!parsed.success) return badRequest(res, parsed.error);
    const { action, actorPassword } = parsed.data;
    const note = parsed.data.note ?? "";

    if ((action === "deactivate" || action === "archive") && !note) {
      return res.status(400).json({ message: "A reason is required for this action.", code: "INVALID_INPUT" });
    }
    const guard = await guardAccountChange(req, target, action);
    if (!guard.ok) return sendGuard(res, guard);
    if (!STATUS_ALLOWED_FROM[action].includes(target.status)) {
      return res.status(400).json({ message: `Can't ${action} an account whose status is ${target.status}.`, code: "INVALID_STATUS" });
    }
    if (!(await confirmActorPassword(req, res, actorPassword))) return;

    if (action === "deactivate") {
      target.statusBeforeDeactivation = target.status;
      target.status = "suspended";
    } else if (action === "reactivate") {
      target.status = target.statusBeforeDeactivation ?? "active";
      target.statusBeforeDeactivation = undefined;
    } else if (action === "archive") {
      target.statusBeforeArchive = target.status;
      target.status = "archived";
      target.archivedAt = new Date();
    } else {
      target.status = target.statusBeforeArchive ?? "active";
      target.statusBeforeArchive = undefined;
      target.archivedAt = undefined;
    }
    await target.save();

    if (action === "deactivate" || action === "archive") {
      await revokeAllSessions(target._id, "deactivated", { by: actorId(req) });
    }
    const info = STATUS_AUDIT[action];
    await notify(target._id, "account_status", info.title, note ? `${info.body} Reason: ${note}` : info.body);
    await recordAudit({
      req,
      action: info.action,
      targetType: "user",
      targetId: target._id,
      targetLabel: accountLabel(target),
      note,
      category: "admin_accounts",
      severity: info.severity,
    });

    res.json({ message: "Account updated.", status: target.status, account: await presentOneAccount(req, target._id) });
  } catch (error) {
    console.error("Failed to change administrator status:", error);
    res.status(500).json({ message: "Failed to update the account." });
  }
}

const noteSchema = z.object({ note: z.string().trim().max(500, "The note can be at most 500 characters.").optional() });

type AccountScope = "admins" | "users";

async function loadScopedTarget(req: Request, res: Response, scope: AccountScope) {
  if (scope === "admins") return loadStaffTarget(req, res);
  const id = requireObjectId(req, res, "id");
  if (!id) return null;
  const target = await User.findById(id);
  if (!target) {
    res.status(404).json({ message: "User not found." });
    return null;
  }
  if (target.defaultRole === "superadmin") {
    res.status(403).json({ message: "The root Super Admin account cannot be managed from user security controls." });
    return null;
  }
  return target;
}

async function forceLogout(req: Request, res: Response, scope: AccountScope) {
  try {
    const target = await loadScopedTarget(req, res, scope);
    if (!target) return;
    const parsed = noteSchema.safeParse(req.body ?? {});
    if (!parsed.success) return badRequest(res, parsed.error);
    const guard = await guardAccountChange(req, target, "force_logout");
    if (!guard.ok) return sendGuard(res, guard);

    const revoked = await revokeAllSessions(target._id, "forced", { by: actorId(req) });
    await notify(target._id, "account_security", "Signed out of all devices", "A super admin signed your account out of every device. Sign in again to continue.");
    await recordAudit({
      req,
      action: "Forced sign-out",
      targetType: "user",
      targetId: target._id,
      targetLabel: accountLabel(target),
      note: parsed.data.note,
      category: "security",
      severity: "warning",
    });
    res.json({ message: "The account was signed out of every device.", revoked });
  } catch (error) {
    console.error("Failed to force sign-out:", error);
    res.status(500).json({ message: "Failed to sign the account out." });
  }
}

async function requirePasswordChange(req: Request, res: Response, scope: AccountScope) {
  try {
    const target = await loadScopedTarget(req, res, scope);
    if (!target) return;
    const parsed = noteSchema.safeParse(req.body ?? {});
    if (!parsed.success) return badRequest(res, parsed.error);
    const guard = await guardAccountChange(req, target, "require_password_change");
    if (!guard.ok) return sendGuard(res, guard);

    target.mustChangePassword = true;
    await target.save();
    const revoked = await revokeAllSessions(target._id, "admin", { by: actorId(req) });
    await notify(target._id, "account_security", "Password change required", "A super admin asked you to choose a new password the next time you sign in.");
    await recordAudit({
      req,
      action: "Required password change",
      targetType: "user",
      targetId: target._id,
      targetLabel: accountLabel(target),
      note: parsed.data.note,
      category: isPrivilegedRole(target.defaultRole) ? "admin_accounts" : "security",
      severity: "warning",
    });
    res.json({ message: "The account must choose a new password at the next sign-in.", revoked });
  } catch (error) {
    console.error("Failed to require a password change:", error);
    res.status(500).json({ message: "Failed to update the account." });
  }
}

/** POST /superadmin/admins/:id/force-logout */
export const forceLogoutAdmin = (req: Request, res: Response) => forceLogout(req, res, "admins");
/** POST /superadmin/admins/:id/require-password-change */
export const requireAdminPasswordChange = (req: Request, res: Response) => requirePasswordChange(req, res, "admins");
/** POST /superadmin/security/users/:id/force-logout (tenant, owner or admin; never another super admin) */
export const forceLogoutUser = (req: Request, res: Response) => forceLogout(req, res, "users");
/** POST /superadmin/security/users/:id/require-password-change */
export const requireUserPasswordChange = (req: Request, res: Response) => requirePasswordChange(req, res, "users");

const resetPasswordSchema = z.object({ newPassword: z.string({ error: "Enter a new password." }), actorPassword: actorPasswordSchema });

/** POST /superadmin/admins/:id/reset-password */
export async function resetAdminPassword(req: Request, res: Response) {
  try {
    const target = await loadStaffTarget(req, res);
    if (!target) return;
    const parsed = resetPasswordSchema.safeParse(req.body);
    if (!parsed.success) return badRequest(res, parsed.error);
    const settings = await getPlatformSettings();
    const lengthError = passwordLengthError(parsed.data.newPassword, settings.security.adminMinPasswordLength);
    if (lengthError) return res.status(400).json({ message: lengthError, code: "INVALID_INPUT" });

    const guard = await guardAccountChange(req, target, "password");
    if (!guard.ok) return sendGuard(res, guard);
    if (target.defaultRole === "superadmin") {
      if (String(target._id) !== actorId(req)) return denyProtected(req, res, target, "password");
      return res.status(403).json({ message: "Change your own password from your settings.", code: "PROTECTED_ACCOUNT" });
    }
    if (!(await confirmActorPassword(req, res, parsed.data.actorPassword))) return;

    target.passwordHash = await bcrypt.hash(parsed.data.newPassword, 12);
    target.mustChangePassword = true;
    await target.save();
    await revokeAllSessions(target._id, "admin", { by: actorId(req) });
    await notify(target._id, "account_security", "Password reset", "A super admin reset your password. Choose a new one when you sign in.");
    await recordAudit({
      req,
      action: "Reset administrator password",
      targetType: "user",
      targetId: target._id,
      targetLabel: accountLabel(target),
      category: "admin_accounts",
      severity: "critical",
    });
    res.json({ message: "Password reset. The administrator must choose a new password at the next sign-in." });
  } catch (error) {
    console.error("Failed to reset administrator password:", error);
    res.status(500).json({ message: "Failed to reset the password." });
  }
}

/* ====================================================================================
 * Security center
 * ==================================================================================== */

/** GET /superadmin/security/login-events */
export async function listLoginEvents(req: Request, res: Response) {
  try {
    const { page, limit, skip } = pagination(req, 25);
    const filter: Record<string, unknown> = {};
    const search = queryString(req.query.search);
    const outcome = queryString(req.query.outcome);
    const reason = queryString(req.query.reason);
    const role = queryString(req.query.role);

    if (outcome === "success") filter.success = true;
    else if (outcome === "failure") filter.success = false;
    if (reason && (LOGIN_EVENT_REASONS as readonly string[]).includes(reason)) filter.reason = reason;
    if (role && (USER_ROLES as readonly string[]).includes(role)) filter.role = role;
    const from = parseDateBound(queryString(req.query.from), false);
    const to = parseDateBound(queryString(req.query.to), true);
    if (from || to) filter.createdAt = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
    if (search) {
      const pattern = new RegExp(escapeRegex(search), "i");
      filter.$or = [{ email: pattern }, { ip: pattern }];
    }

    const [events, total] = await Promise.all([
      LoginEvent.find(filter).select("-__v").sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      LoginEvent.countDocuments(filter),
    ]);
    res.json({ events, total, page, pages: Math.max(1, Math.ceil(total / limit)) });
  } catch (error) {
    console.error("Failed to list login events:", error);
    res.status(500).json({ message: "Failed to load sign-in activity." });
  }
}

interface SessionRow {
  sid: string;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  ip?: string;
  userAgent?: string;
  user: { _id: mongoose.Types.ObjectId; firstName: string; lastName: string; email: string; defaultRole: UserRole };
}

/** GET /superadmin/security/sessions?role=&search=&page=&limit= */
export async function listSessions(req: Request, res: Response) {
  try {
    const { page, limit, skip } = pagination(req, 50);
    const settings = await getPlatformSettings();
    const role = queryString(req.query.role);
    const search = queryString(req.query.search);
    const match: Record<string, unknown> = {};
    if (role && role !== "all" && (USER_ROLES as readonly string[]).includes(role)) match["user.defaultRole"] = role;
    if (search) {
      const pattern = new RegExp(escapeRegex(search), "i");
      match.$or = [{ "user.email": pattern }, { "user.firstName": pattern }, { "user.lastName": pattern }, { ip: pattern }];
    }

    const [result] = await Session.aggregate<{ rows: SessionRow[]; total: { count: number }[] }>([
      ...liveSessionStages(settings, new Date(), { withUser: true }),
      { $match: match },
      {
        $facet: {
          rows: [
            { $sort: { lastSeenAt: -1 } },
            { $skip: skip },
            { $limit: limit },
            { $project: { _id: 0, sid: 1, createdAt: 1, lastSeenAt: 1, expiresAt: 1, ip: 1, userAgent: 1, user: 1 } },
          ],
          total: [{ $count: "count" }],
        },
      },
    ]);

    const selfId = actorId(req);
    const total = result?.total[0]?.count ?? 0;
    res.json({
      sessions: (result?.rows ?? []).map((row) => ({
        sid: row.sid,
        user: {
          _id: String(row.user._id),
          name: `${row.user.firstName} ${row.user.lastName}`.trim(),
          email: row.user.email,
          role: row.user.defaultRole,
        },
        createdAt: row.createdAt,
        lastSeenAt: row.lastSeenAt,
        expiresAt: row.expiresAt,
        ip: row.ip,
        userAgent: row.userAgent,
        current: row.sid === req.auth?.sid,
        protected: row.user.defaultRole === "superadmin" && String(row.user._id) !== selfId,
      })),
      total,
      page,
      pages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (error) {
    console.error("Failed to list sessions:", error);
    res.status(500).json({ message: "Failed to load sessions." });
  }
}

/** DELETE /superadmin/security/sessions/:sid — never another super admin's session. */
export async function revokeSessionById(req: Request, res: Response) {
  try {
    const sid = routeParam(req.params.sid as string | string[] | undefined);
    if (!sid || !SESSION_ID_PATTERN.test(sid)) return res.status(404).json({ message: "Session not found." });
    const session = await Session.findOne({ sid, revokedAt: null, expiresAt: { $gt: new Date() } }).lean();
    if (!session) return res.status(404).json({ message: "Session not found or already ended." });
    const owner = await User.findById(session.userId).select("firstName lastName email defaultRole status");
    const selfId = actorId(req);
    const self = owner ? String(owner._id) === selfId : false;
    if (owner && owner.defaultRole === "superadmin" && !self) return denyProtected(req, res, owner, "revoke session");

    const reason = self ? (sid === req.auth?.sid ? "logout" : "other_devices") : "admin";
    const revoked = await revokeSession(sid, reason, selfId);
    await recordAudit({
      req,
      action: "Revoked session",
      targetType: "session",
      targetId: owner?._id ?? session.userId,
      targetLabel: owner ? `Session of ${accountLabel(owner)}` : "Session of a deleted account",
      note: [session.ip && `IP ${session.ip}`, session.userAgent].filter(Boolean).join(" · ") || undefined,
      category: "security",
      severity: self ? "info" : "warning",
    });
    res.json({ message: "Session ended.", revoked });
  } catch (error) {
    console.error("Failed to revoke session:", error);
    res.status(500).json({ message: "Failed to end the session." });
  }
}

/** GET /superadmin/security/suspicious */
export async function getSuspiciousActivity(_req: Request, res: Response) {
  try {
    res.json({ flags: await detectSuspiciousActivity() });
  } catch (error) {
    console.error("Failed to detect suspicious activity:", error);
    res.status(500).json({ message: "Failed to check for suspicious activity." });
  }
}

/* ====================================================================================
 * Platform settings
 * ==================================================================================== */

/** GET /superadmin/settings */
export async function getSettings(_req: Request, res: Response) {
  try {
    const record = await getPlatformSettingsRecord();
    res.json({ settings: record.settings, updatedAt: record.updatedAt ?? undefined, updatedByName: record.updatedByName ?? undefined });
  } catch (error) {
    console.error("Failed to load platform settings:", error);
    res.status(500).json({ message: "Failed to load settings." });
  }
}

const settingsPatchSchema = z.object({
  values: z.unknown(),
  actorPassword: z.string().max(200).optional(),
});

const SETTINGS_SEVERITY: Partial<Record<string, AuditSeverity>> = { security: "critical", accountInactivity: "warning" };

/** PATCH /superadmin/settings/:section { values, actorPassword? } */
export async function updateSettings(req: Request, res: Response) {
  try {
    const section = routeParam(req.params.section as string | string[] | undefined);
    if (!isPlatformSettingsSection(section)) {
      return res.status(404).json({ message: "Unknown settings section.", code: "UNKNOWN_SECTION" });
    }
    const parsed = settingsPatchSchema.safeParse(req.body ?? {});
    if (!parsed.success) return badRequest(res, parsed.error);
    if (parsed.data.values === undefined) {
      return res.status(400).json({ message: "Send the settings values.", code: "INVALID_SETTINGS" });
    }

    if ((SETTINGS_SECTIONS_REQUIRING_PASSWORD as readonly string[]).includes(section)) {
      if (!parsed.data.actorPassword) {
        return res.status(400).json({ message: "Confirm with your password to change these settings.", code: "PASSWORD_REQUIRED" });
      }
      if (!(await confirmActorPassword(req, res, parsed.data.actorPassword))) return;
    }

    let result;
    try {
      result = await updatePlatformSettingsSection(section, parsed.data.values, { id: actorId(req) });
    } catch (error) {
      if (error instanceof PlatformSettingsError) return res.status(error.status).json({ message: error.message, code: error.code });
      throw error;
    }

    const label = `${PLATFORM_SETTINGS_LABELS[section].label} settings`;
    const category: AuditCategory = "settings";
    for (const change of result.changes) {
      await recordAudit({
        req,
        action: "Changed platform setting",
        targetType: "settings",
        targetLabel: label,
        note: change,
        category,
        severity: SETTINGS_SEVERITY[section] ?? "info",
      });
    }

    res.json({ settings: result.settings, changes: result.changes });
  } catch (error) {
    console.error("Failed to update platform settings:", error);
    res.status(500).json({ message: "Failed to save settings." });
  }
}

/* ====================================================================================
 * Announcements
 * ==================================================================================== */

const announcementSchema = z.object({
  title: z.string({ error: "Write a title." }).trim().min(1, "Write a title.").max(80, "The title can be at most 80 characters."),
  message: z.string({ error: "Write a message." }).trim().min(1, "Write a message.").max(500, "The message can be at most 500 characters."),
  roles: z
    .array(z.enum(USER_ROLES, { error: "Choose roles from tenant, owner, admin and super admin." }), { error: "Choose who gets it." })
    .min(1, "Choose at least one role.")
    .max(USER_ROLES.length * 2)
    .transform((roles) => [...new Set(roles)]),
});

const ANNOUNCEMENT_BATCH = 25;

/** POST /superadmin/announcements — in-app system_announcement (notify() applies each recipient's preferences). */
export async function sendAnnouncement(req: Request, res: Response) {
  try {
    const parsed = announcementSchema.safeParse(req.body);
    if (!parsed.success) return badRequest(res, parsed.error);
    const { title, message, roles } = parsed.data;

    const recipients = await User.find({ defaultRole: { $in: roles }, status: { $ne: "archived" } }).select("_id").lean();
    for (let index = 0; index < recipients.length; index += ANNOUNCEMENT_BATCH) {
      await Promise.all(
        recipients.slice(index, index + ANNOUNCEMENT_BATCH).map((user) => notify(user._id, "system_announcement", title, message))
      );
    }

    await recordAudit({
      req,
      action: "Sent announcement",
      targetType: "system",
      targetLabel: `Announcement: ${title}`,
      note: `To ${roles.join(", ")} (${recipients.length} account${recipients.length === 1 ? "" : "s"}): ${message}`,
      category: "system",
      severity: "info",
    });
    res.json({ message: "Announcement sent.", recipients: recipients.length });
  } catch (error) {
    console.error("Failed to send announcement:", error);
    res.status(500).json({ message: "Failed to send the announcement." });
  }
}
