import mongoose, { Schema } from "mongoose";
import { truncateSetter } from "../utils/strings";

export const AUDIT_TARGET_TYPES = [
  "owner",
  "listing",
  "user",
  "payment",
  "settings",
  "session",
  "support",
  "system",
] as const;
export type AuditTargetType = (typeof AUDIT_TARGET_TYPES)[number];

export const AUDIT_CATEGORIES = [
  "account",
  "admin_accounts",
  "verification",
  "listing",
  "payment",
  "security",
  "settings",
  "support",
  "system",
] as const;
export type AuditCategory = (typeof AUDIT_CATEGORIES)[number];

export const AUDIT_SEVERITIES = ["info", "warning", "critical"] as const;
export type AuditSeverity = (typeof AUDIT_SEVERITIES)[number];

export interface IAuditLog {
  /** Missing for system jobs and server-console actions. */
  actorId?: mongoose.Types.ObjectId;
  actorName: string;
  actorRole?: string;
  action: string;
  targetType: AuditTargetType;
  /** Missing when the target has no document id (for example some system actions). */
  targetId?: mongoose.Types.ObjectId;
  targetLabel: string;
  note?: string;
  /** Missing on entries written before categories existed; derive with auditCategoryFor(). */
  category?: AuditCategory;
  /** Defaults to "info"; missing on older entries (treat as "info"). */
  severity?: AuditSeverity;
  ip?: string;
  createdAt?: Date;
}

const auditLogSchema = new Schema<IAuditLog>(
  {
    actorId: { type: Schema.Types.ObjectId, ref: "User" },
    actorName: { type: String, required: true },
    actorRole: { type: String },
    action: { type: String, required: true },
    targetType: { type: String, enum: AUDIT_TARGET_TYPES, required: true },
    targetId: { type: Schema.Types.ObjectId },
    targetLabel: { type: String, required: true },
    note: { type: String },
    category: { type: String, enum: AUDIT_CATEGORIES },
    severity: { type: String, enum: AUDIT_SEVERITIES, default: "info" },
    ip: { type: String, set: truncateSetter(100) },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ category: 1, createdAt: -1 });
auditLogSchema.index({ actorId: 1, createdAt: -1 });

export const AuditLog = mongoose.model<IAuditLog>("AuditLog", auditLogSchema);
