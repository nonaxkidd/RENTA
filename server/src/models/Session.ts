import mongoose, { Schema, type HydratedDocument } from "mongoose";
import { truncateSetter } from "../utils/strings";

export const SESSION_REVOKE_REASONS = [
  "logout",
  "forced",
  "password_change",
  "other_devices",
  "admin",
  "idle",
  "deactivated",
  "email_change",
] as const;
export type SessionRevokeReason = (typeof SESSION_REVOKE_REASONS)[number];

/** Session ids are 32 lowercase hex characters (16 random bytes). The JWT itself is never stored. */
export const SESSION_ID_PATTERN = /^[a-f0-9]{32}$/;

/** MongoDB deletes a session this long after it expired (kept meanwhile for the security center). */
export const SESSION_RETENTION_SECONDS = 30 * 24 * 3600;

export interface ISession {
  userId: mongoose.Types.ObjectId;
  sid: string;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  ip?: string;
  userAgent?: string;
  revokedAt?: Date;
  revokedReason?: SessionRevokeReason;
  revokedBy?: mongoose.Types.ObjectId;
}

export type SessionDocument = HydratedDocument<ISession>;

const sessionSchema = new Schema<ISession>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    sid: { type: String, required: true, unique: true, match: SESSION_ID_PATTERN },
    lastSeenAt: { type: Date, required: true, default: Date.now },
    expiresAt: { type: Date, required: true },
    ip: { type: String, set: truncateSetter(100) },
    userAgent: { type: String, set: truncateSetter(300) },
    revokedAt: { type: Date },
    revokedReason: { type: String, enum: SESSION_REVOKE_REASONS },
    revokedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: SESSION_RETENTION_SECONDS });

export const Session = mongoose.model<ISession>("Session", sessionSchema);
