import type { Request } from "express";
import mongoose from "mongoose";
import {
  AuditLog,
  type AuditCategory,
  type AuditSeverity,
  type AuditTargetType,
} from "../models/AuditLog";
import { User } from "../models/User";
import { clientIp } from "../utils/requestInfo";

/**
 * Categories an admin (not super admin) would be allowed to see. Note: the audit log itself is
 * super-admin-only (SPEC §13.2), so this list is informational for now.
 */
export const ADMIN_VISIBLE_AUDIT_CATEGORIES = [
  "account",
  "verification",
  "listing",
  "payment",
  "support",
] as const satisfies readonly AuditCategory[];

export interface AuditInput {
  /** When given: actor id/role fall back to req.auth, and the client IP is recorded. */
  req?: Request;
  /** Explicit actor. Pass `null` for system/console actions (stored without actorId). */
  actorId?: string | mongoose.Types.ObjectId | null;
  /** Looked up from the actor's account when omitted ("System" when there is no actor). */
  actorName?: string;
  actorRole?: string;
  action: string;
  targetType: AuditTargetType;
  targetId?: string | mongoose.Types.ObjectId | null;
  targetLabel: string;
  note?: string | null;
  /** Derived with auditCategoryFor(action, targetType) when omitted. */
  category?: AuditCategory;
  /** Defaults to "info". */
  severity?: AuditSeverity;
  /** Write inside this transaction (runWithTransaction). Errors are then re-thrown. */
  session?: mongoose.ClientSession;
}

const PAYMENT_ACTION = /payment|refund/i;
const ADMIN_ACCOUNT_ACTION = /super ?admin|administrator/i;
const MAX_NOTE_LENGTH = 2000;

/**
 * Category for an entry that was written without one. Legacy notes: refunds were logged with
 * targetType "listing", and staff-account actions with targetType "user".
 */
export function auditCategoryFor(action: string, targetType: AuditTargetType | string): AuditCategory {
  switch (targetType) {
    case "settings":
      return "settings";
    case "session":
      return "security";
    case "support":
      return "support";
    case "payment":
      return "payment";
    case "listing":
      return PAYMENT_ACTION.test(action) ? "payment" : "listing";
    case "owner":
      return "verification";
    case "user":
      return ADMIN_ACCOUNT_ACTION.test(action) ? "admin_accounts" : "account";
    default:
      return "system";
  }
}

const KNOWN_TARGET_TYPES = ["settings", "session", "support", "payment", "listing", "owner", "user"];

/** Conditions that make auditCategoryFor() return `category` for an entry stored without one. */
function legacyCategoryConditions(category: AuditCategory): Record<string, unknown> {
  switch (category) {
    case "settings":
      return { targetType: "settings" };
    case "security":
      return { targetType: "session" };
    case "support":
      return { targetType: "support" };
    case "payment":
      return { $or: [{ targetType: "payment" }, { targetType: "listing", action: PAYMENT_ACTION }] };
    case "listing":
      return { targetType: "listing", action: { $not: PAYMENT_ACTION } };
    case "verification":
      return { targetType: "owner" };
    case "admin_accounts":
      return { targetType: "user", action: ADMIN_ACCOUNT_ACTION };
    case "account":
      return { targetType: "user", action: { $not: ADMIN_ACCOUNT_ACTION } };
    case "system":
      return { targetType: { $nin: KNOWN_TARGET_TYPES } };
  }
}

/**
 * MongoDB filter for "entries in this category", including legacy entries without a stored
 * category (matched the same way auditCategoryFor() derives it). Combine with other filters via $and.
 */
export function auditCategoryFilter(category: AuditCategory): Record<string, unknown> {
  return { $or: [{ category }, { category: null, ...legacyCategoryConditions(category) }] };
}

function toObjectId(value: unknown): mongoose.Types.ObjectId | undefined {
  if (value instanceof mongoose.Types.ObjectId) return value;
  if (typeof value === "string" && mongoose.isValidObjectId(value)) return new mongoose.Types.ObjectId(value);
  return undefined;
}

/**
 * Writes one audit entry. Never throws (errors are logged) — except when `session` is given,
 * where the error is re-thrown so the surrounding transaction aborts (same rule as notify()).
 */
export async function recordAudit(input: AuditInput): Promise<void> {
  try {
    const actorId = toObjectId(input.actorId !== undefined ? input.actorId : input.req?.auth?.userId);
    let actorName = input.actorName?.trim() || undefined;
    let actorRole = input.actorRole || (input.actorId === undefined ? input.req?.auth?.role : undefined);

    if (actorId && (!actorName || !actorRole)) {
      const actor = await User.findById(actorId).select("firstName lastName defaultRole").lean();
      if (actor) {
        actorName = actorName || `${actor.firstName} ${actor.lastName}`.trim() || undefined;
        actorRole = actorRole || actor.defaultRole;
      }
    }

    const note = input.note?.trim();

    await AuditLog.create(
      [
        {
          actorId,
          actorName: actorName || (actorId ? "Administrator" : "System"),
          actorRole: actorRole || undefined,
          action: input.action,
          targetType: input.targetType,
          targetId: toObjectId(input.targetId),
          targetLabel: input.targetLabel?.trim() || "(none)",
          note: note ? note.slice(0, MAX_NOTE_LENGTH) : undefined,
          category: input.category ?? auditCategoryFor(input.action, input.targetType),
          severity: input.severity ?? "info",
          ip: input.req ? clientIp(input.req) : undefined,
        },
      ],
      input.session ? { session: input.session } : undefined
    );
  } catch (error) {
    console.error("Failed to record audit entry:", error);
    if (input.session) throw error;
  }
}
