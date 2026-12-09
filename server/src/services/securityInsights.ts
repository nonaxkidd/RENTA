import mongoose, { type PipelineStage } from "mongoose";
import type { AuditSeverity } from "../models/AuditLog";
import { LoginEvent, type LoginEventReason } from "../models/LoginEvent";
import { Session } from "../models/Session";
import { User } from "../models/User";
import { getPlatformSettings, type PlatformSettings } from "./platformSettings";

/**
 * Security insights for the super admin security center: which sessions are live, and the
 * suspicious-activity rules (SPEC §4.4 GET /superadmin/security/suspicious).
 */

export const STAFF_ROLES = ["admin", "superadmin"] as const;

/** Login failures that count as credential failures (an unverified email is not a guess). */
export const FAILED_LOGIN_REASONS = ["bad_password", "no_account", "blocked"] as const satisfies readonly LoginEventReason[];

export const SUSPICIOUS_RULES = {
  repeatedFailures: { minFailures: 5, windowHours: 24 },
  ipSpray: { minEmails: 3, windowHours: 24 },
  successAfterFailures: { minFailures: 3, lookbackMinutes: 60, windowHours: 24 },
  adminFailedLogins: { windowHours: 24 },
  dormantAdmin: { days: 30 },
  manySessions: { minSessions: 5 },
} as const;

export type SuspiciousFlagType =
  | "repeated_failures"
  | "ip_spray"
  | "success_after_failures"
  | "admin_failed_logins"
  | "dormant_admin"
  | "many_sessions";

export interface SuspiciousFlag {
  /** Stable id, e.g. "repeated_failures:ana@gmail.com". */
  id: string;
  type: SuspiciousFlagType;
  severity: AuditSeverity;
  title: string;
  detail: string;
  userId?: string;
  email?: string;
  ip?: string;
  count: number;
  lastSeenAt: Date;
}

const HOUR = 3600_000;
const MAX_FLAGS_PER_RULE = 50;
const SEVERITY_ORDER: Record<AuditSeverity, number> = { critical: 0, warning: 1, info: 2 };

function plural(count: number, word: string, many = `${word}s`) {
  return `${count} ${count === 1 ? word : many}`;
}

/* ====================================================================================
 * Live sessions
 * ==================================================================================== */

export interface SessionIdleCutoffs {
  /** Tenants and owners: sessions last seen before this are idle-expired (null = no idle timeout). */
  member: Date | null;
  /** Admins and super admins. */
  staff: Date | null;
}

export function sessionIdleCutoffs(settings: PlatformSettings, now = new Date()): SessionIdleCutoffs {
  const { sessionIdleTimeoutMinutes: member, adminSessionIdleTimeoutMinutes: staff } = settings.accountInactivity;
  return {
    member: member > 0 ? new Date(now.getTime() - member * 60_000) : null,
    staff: staff > 0 ? new Date(now.getTime() - staff * 60_000) : null,
  };
}

export type SessionScope = "all" | "staff" | "members";

export interface LiveSessionStageOptions {
  /** Extra conditions on the session documents (e.g. `{ userId: { $in: ids } }`). */
  match?: Record<string, unknown>;
  /** "staff"/"members" when the caller's match already limits sessions to that kind of user. */
  scope?: SessionScope;
  /** Adds `user: { _id, firstName, lastName, email, defaultRole, status }` (sessions of deleted users are dropped). */
  withUser?: boolean;
}

/**
 * Aggregation stages that keep only live sessions: not revoked, not expired and not idle for longer
 * than the role's idle timeout (the same rules `authenticate` applies).
 */
export function liveSessionStages(
  settings: PlatformSettings,
  now = new Date(),
  options: LiveSessionStageOptions = {}
): PipelineStage[] {
  const cutoffs = sessionIdleCutoffs(settings, now);
  const scope = options.scope ?? "all";
  const sameCutoff = (cutoffs.member?.getTime() ?? null) === (cutoffs.staff?.getTime() ?? null);
  const needsRole = scope === "all" && !sameCutoff;
  const directCutoff = scope === "staff" ? cutoffs.staff : scope === "members" ? cutoffs.member : needsRole ? null : cutoffs.member;

  const match: Record<string, unknown> = { revokedAt: null, expiresAt: { $gt: now }, ...(options.match ?? {}) };
  if (directCutoff) match.lastSeenAt = { $gte: directCutoff };

  const stages: PipelineStage[] = [{ $match: match }];
  if (needsRole || options.withUser) {
    stages.push(
      { $lookup: { from: User.collection.name, localField: "userId", foreignField: "_id", as: "user" } },
      { $unwind: "$user" },
      {
        $addFields: {
          user: {
            _id: "$user._id",
            firstName: "$user.firstName",
            lastName: "$user.lastName",
            email: "$user.email",
            defaultRole: "$user.defaultRole",
            status: "$user.status",
          },
        },
      }
    );
    if (needsRole) {
      const staffCondition: Record<string, unknown> = { "user.defaultRole": { $in: STAFF_ROLES } };
      const memberCondition: Record<string, unknown> = { "user.defaultRole": { $nin: STAFF_ROLES } };
      if (cutoffs.staff) staffCondition.lastSeenAt = { $gte: cutoffs.staff };
      if (cutoffs.member) memberCondition.lastSeenAt = { $gte: cutoffs.member };
      stages.push({ $match: { $or: [staffCondition, memberCondition] } });
    }
  }
  return stages;
}

/** Live session count per user id (users of one kind: pass scope "staff" or "members" when known). */
export async function countLiveSessionsByUser(
  userIds: readonly (mongoose.Types.ObjectId | string)[],
  settings: PlatformSettings,
  now = new Date(),
  scope: SessionScope = "all"
): Promise<Map<string, number>> {
  const ids = userIds.map((id) => new mongoose.Types.ObjectId(String(id)));
  if (ids.length === 0) return new Map();
  const rows = await Session.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
    ...liveSessionStages(settings, now, { match: { userId: { $in: ids } }, scope }),
    { $group: { _id: "$userId", count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((row) => [String(row._id), row.count]));
}

/** Every live session on the platform. */
export async function countLiveSessions(settings: PlatformSettings, now = new Date()): Promise<number> {
  const rows = await Session.aggregate<{ count: number }>([...liveSessionStages(settings, now), { $count: "count" }]);
  return rows[0]?.count ?? 0;
}

/* ====================================================================================
 * Suspicious activity
 * ==================================================================================== */

interface StaffAccount {
  _id: mongoose.Types.ObjectId;
  email: string;
  defaultRole: "admin" | "superadmin";
  status: string;
  createdAt?: Date;
  lastLoginAt?: Date;
  lastActiveAt?: Date;
}

function roleLabel(role: string | undefined) {
  return role === "superadmin" ? "super admin" : role === "admin" ? "administrator" : role ?? "account";
}

async function adminFailedLogins(staff: StaffAccount[], now: Date): Promise<SuspiciousFlag[]> {
  if (staff.length === 0) return [];
  const since = new Date(now.getTime() - SUSPICIOUS_RULES.adminFailedLogins.windowHours * HOUR);
  const byId = new Map(staff.map((account) => [String(account._id), account]));
  const byEmail = new Map(staff.map((account) => [account.email.toLowerCase(), account]));
  const rows = await LoginEvent.aggregate<{ _id: { userId?: mongoose.Types.ObjectId; email: string }; count: number; lastSeenAt: Date; ips: (string | null)[] }>([
    {
      $match: {
        success: false,
        createdAt: { $gte: since },
        $or: [{ userId: { $in: staff.map((account) => account._id) } }, { email: { $in: [...byEmail.keys()] } }],
      },
    },
    { $group: { _id: { userId: "$userId", email: "$email" }, count: { $sum: 1 }, lastSeenAt: { $max: "$createdAt" }, ips: { $addToSet: "$ip" } } },
  ]);

  const totals = new Map<string, { account: StaffAccount; count: number; lastSeenAt: Date; ips: Set<string> }>();
  for (const row of rows) {
    const account = (row._id.userId && byId.get(String(row._id.userId))) || byEmail.get(row._id.email);
    if (!account) continue;
    const key = String(account._id);
    const entry = totals.get(key) ?? { account, count: 0, lastSeenAt: row.lastSeenAt, ips: new Set<string>() };
    entry.count += row.count;
    if (row.lastSeenAt > entry.lastSeenAt) entry.lastSeenAt = row.lastSeenAt;
    row.ips.forEach((ip) => ip && entry.ips.add(ip));
    totals.set(key, entry);
  }

  return [...totals.values()].map(({ account, count, lastSeenAt, ips }) => ({
    id: `admin_failed_logins:${account._id}`,
    type: "admin_failed_logins",
    severity: account.defaultRole === "superadmin" || count >= SUSPICIOUS_RULES.repeatedFailures.minFailures ? "critical" : "warning",
    title: `Failed sign-in on ${account.defaultRole === "superadmin" ? "a super admin" : "an administrator"} account`,
    detail: `${plural(count, "failed sign-in")} for ${account.email} (${roleLabel(account.defaultRole)}) in the last 24 hours${
      ips.size ? ` from ${plural(ips.size, "IP address", "IP addresses")}` : ""
    }.`,
    userId: String(account._id),
    email: account.email,
    count,
    lastSeenAt,
  }));
}

async function repeatedFailures(now: Date, skipEmails: Set<string>): Promise<SuspiciousFlag[]> {
  const rule = SUSPICIOUS_RULES.repeatedFailures;
  const rows = await LoginEvent.aggregate<{ _id: string; count: number; lastSeenAt: Date; userId?: mongoose.Types.ObjectId; ips: (string | null)[] }>([
    { $match: { success: false, reason: { $in: FAILED_LOGIN_REASONS }, createdAt: { $gte: new Date(now.getTime() - rule.windowHours * HOUR) } } },
    { $group: { _id: "$email", count: { $sum: 1 }, lastSeenAt: { $max: "$createdAt" }, userId: { $max: "$userId" }, ips: { $addToSet: "$ip" } } },
    { $match: { count: { $gte: rule.minFailures } } },
    { $sort: { count: -1 } },
    { $limit: MAX_FLAGS_PER_RULE + skipEmails.size },
  ]);
  return rows
    .filter((row) => !skipEmails.has(row._id))
    .slice(0, MAX_FLAGS_PER_RULE)
    .map((row) => {
      const ips = row.ips.filter(Boolean).length;
      return {
        id: `repeated_failures:${row._id}`,
        type: "repeated_failures" as const,
        severity: row.count >= rule.minFailures * 3 ? ("critical" as const) : ("warning" as const),
        title: "Repeated failed sign-ins",
        detail: `${plural(row.count, "failed sign-in")} for ${row._id} in the last 24 hours${
          ips ? ` from ${plural(ips, "IP address", "IP addresses")}` : ""
        }.`,
        userId: row.userId ? String(row.userId) : undefined,
        email: row._id,
        count: row.count,
        lastSeenAt: row.lastSeenAt,
      };
    });
}

async function ipSpray(now: Date): Promise<SuspiciousFlag[]> {
  const rule = SUSPICIOUS_RULES.ipSpray;
  const rows = await LoginEvent.aggregate<{ _id: string; emailCount: number; attempts: number; lastSeenAt: Date }>([
    {
      $match: {
        success: false,
        reason: { $in: FAILED_LOGIN_REASONS },
        createdAt: { $gte: new Date(now.getTime() - rule.windowHours * HOUR) },
        ip: { $nin: [null, ""] },
      },
    },
    { $group: { _id: "$ip", emails: { $addToSet: "$email" }, attempts: { $sum: 1 }, lastSeenAt: { $max: "$createdAt" } } },
    { $project: { emailCount: { $size: "$emails" }, attempts: 1, lastSeenAt: 1 } },
    { $match: { emailCount: { $gte: rule.minEmails } } },
    { $sort: { emailCount: -1 } },
    { $limit: MAX_FLAGS_PER_RULE },
  ]);
  return rows.map((row) => ({
    id: `ip_spray:${row._id}`,
    type: "ip_spray",
    severity: row.emailCount >= rule.minEmails * 3 ? "critical" : "warning",
    title: "Failed sign-ins on many accounts from one IP address",
    detail: `${row._id} failed to sign in to ${plural(row.emailCount, "account")} (${plural(row.attempts, "attempt")}) in the last 24 hours.`,
    ip: row._id,
    count: row.emailCount,
    lastSeenAt: row.lastSeenAt,
  }));
}

async function successAfterFailures(now: Date, staffEmails: Set<string>): Promise<SuspiciousFlag[]> {
  const rule = SUSPICIOUS_RULES.successAfterFailures;
  const lookback = rule.lookbackMinutes * 60_000;
  const windowStart = new Date(now.getTime() - rule.windowHours * HOUR);
  const failureStart = new Date(windowStart.getTime() - lookback);

  const candidates = await LoginEvent.aggregate<{ _id: string }>([
    { $match: { success: false, reason: { $in: FAILED_LOGIN_REASONS }, createdAt: { $gte: failureStart } } },
    { $group: { _id: "$email", count: { $sum: 1 } } },
    { $match: { count: { $gte: rule.minFailures } } },
    { $limit: 500 },
  ]);
  if (candidates.length === 0) return [];
  const emails = candidates.map((row) => row._id);

  const [successes, failures] = await Promise.all([
    LoginEvent.find({ email: { $in: emails }, success: true, createdAt: { $gte: windowStart } })
      .select("email userId ip createdAt")
      .sort({ createdAt: -1 })
      .lean(),
    LoginEvent.find({ email: { $in: emails }, success: false, reason: { $in: FAILED_LOGIN_REASONS }, createdAt: { $gte: failureStart } })
      .select("email createdAt")
      .lean(),
  ]);

  const failureTimes = new Map<string, number[]>();
  for (const failure of failures) {
    const list = failureTimes.get(failure.email) ?? [];
    list.push(failure.createdAt.getTime());
    failureTimes.set(failure.email, list);
  }

  const flags: SuspiciousFlag[] = [];
  const flagged = new Set<string>();
  for (const success of successes) {
    if (flagged.has(success.email)) continue; // newest success first: one flag per email
    const at = success.createdAt.getTime();
    const before = (failureTimes.get(success.email) ?? []).filter((time) => time < at && time >= at - lookback).length;
    if (before < rule.minFailures) continue;
    flagged.add(success.email);
    flags.push({
      id: `success_after_failures:${success.email}`,
      type: "success_after_failures",
      severity: staffEmails.has(success.email) ? "critical" : "warning",
      title: "Sign-in succeeded after failed attempts",
      detail: `${success.email} signed in after ${plural(before, "failed attempt")} in the hour before${success.ip ? ` (from ${success.ip})` : ""}.`,
      userId: success.userId ? String(success.userId) : undefined,
      email: success.email,
      ip: success.ip ?? undefined,
      count: before,
      lastSeenAt: success.createdAt,
    });
    if (flags.length >= MAX_FLAGS_PER_RULE) break;
  }
  return flags;
}

function dormantAdmins(staff: StaffAccount[], now: Date): SuspiciousFlag[] {
  const days = SUSPICIOUS_RULES.dormantAdmin.days;
  const cutoff = now.getTime() - days * 24 * HOUR;
  const flags: SuspiciousFlag[] = [];
  for (const account of staff) {
    if (account.status !== "active") continue;
    const times = [account.lastLoginAt, account.lastActiveAt].filter((value): value is Date => value instanceof Date).map((d) => d.getTime());
    const last = times.length ? Math.max(...times) : account.createdAt?.getTime();
    if (last === undefined || last >= cutoff) continue;
    const idleDays = Math.floor((now.getTime() - last) / (24 * HOUR));
    const signedIn = times.length > 0;
    flags.push({
      id: `dormant_admin:${account._id}`,
      type: "dormant_admin",
      severity: "warning",
      title: `Dormant ${roleLabel(account.defaultRole)} account`,
      detail: `${account.email} has ${signedIn ? "not signed in" : "never signed in"} for ${plural(idleDays, "day")}. Deactivate it if it is no longer needed.`,
      userId: String(account._id),
      email: account.email,
      count: idleDays,
      lastSeenAt: new Date(last),
    });
  }
  return flags.slice(0, MAX_FLAGS_PER_RULE);
}

async function manySessions(settings: PlatformSettings, now: Date): Promise<SuspiciousFlag[]> {
  const rule = SUSPICIOUS_RULES.manySessions;
  const rows = await Session.aggregate<{
    _id: mongoose.Types.ObjectId;
    count: number;
    lastSeenAt: Date;
    ips: (string | null)[];
    user: { email: string; defaultRole: string };
  }>([
    ...liveSessionStages(settings, now),
    { $group: { _id: "$userId", count: { $sum: 1 }, lastSeenAt: { $max: "$lastSeenAt" }, ips: { $addToSet: "$ip" } } },
    { $match: { count: { $gte: rule.minSessions } } },
    { $sort: { count: -1 } },
    { $limit: MAX_FLAGS_PER_RULE },
    { $lookup: { from: User.collection.name, localField: "_id", foreignField: "_id", as: "user" } },
    { $unwind: "$user" },
    { $project: { count: 1, lastSeenAt: 1, ips: 1, "user.email": 1, "user.defaultRole": 1 } },
  ]);
  return rows.map((row) => {
    const ips = row.ips.filter(Boolean).length;
    return {
      id: `many_sessions:${row._id}`,
      type: "many_sessions",
      severity: row.count >= rule.minSessions * 2 ? "critical" : "warning",
      title: "Many active sessions",
      detail: `${row.user.email} (${roleLabel(row.user.defaultRole)}) has ${plural(row.count, "active session")}${
        ips ? ` from ${plural(ips, "IP address", "IP addresses")}` : ""
      }.`,
      userId: String(row._id),
      email: row.user.email,
      count: row.count,
      lastSeenAt: row.lastSeenAt,
    };
  });
}

/**
 * Runs every suspicious-activity rule. Sorted by severity (critical first), then newest.
 * A staff account flagged by admin_failed_logins is not flagged again by repeated_failures.
 */
export async function detectSuspiciousActivity(now = new Date(), settings?: PlatformSettings): Promise<SuspiciousFlag[]> {
  const current = settings ?? (await getPlatformSettings());
  const staff = await User.find({ defaultRole: { $in: STAFF_ROLES }, status: { $ne: "archived" } })
    .select("email defaultRole status createdAt lastLoginAt lastActiveAt")
    .lean<StaffAccount[]>();
  const staffEmails = new Set(staff.map((account) => account.email.toLowerCase()));

  const adminFlags = await adminFailedLogins(staff, now);
  const skip = new Set(adminFlags.map((flag) => flag.email ?? ""));
  const [repeated, spray, afterFailures, sessions] = await Promise.all([
    repeatedFailures(now, skip),
    ipSpray(now),
    successAfterFailures(now, staffEmails),
    manySessions(current, now),
  ]);

  return [...adminFlags, ...repeated, ...spray, ...afterFailures, ...dormantAdmins(staff, now), ...sessions].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || b.lastSeenAt.getTime() - a.lastSeenAt.getTime()
  );
}
