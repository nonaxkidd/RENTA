import mongoose, { Schema } from "mongoose";
import { USER_ROLES, type UserRole } from "./User";
import { emailSetter, truncateSetter } from "../utils/strings";

export const LOGIN_EVENT_REASONS = ["ok", "bad_password", "no_account", "blocked", "unverified"] as const;
export type LoginEventReason = (typeof LOGIN_EVENT_REASONS)[number];

/** MongoDB deletes login events after 180 days. */
export const LOGIN_EVENT_RETENTION_SECONDS = 180 * 24 * 3600;

export interface ILoginEvent {
  userId?: mongoose.Types.ObjectId;
  email: string;
  role?: UserRole;
  success: boolean;
  reason: LoginEventReason;
  ip?: string;
  userAgent?: string;
  createdAt: Date;
}

const loginEventSchema = new Schema<ILoginEvent>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", index: true },
    email: { type: String, required: true, set: emailSetter(254), index: true },
    role: { type: String, enum: USER_ROLES },
    success: { type: Boolean, required: true },
    reason: { type: String, enum: LOGIN_EVENT_REASONS, required: true },
    ip: { type: String, set: truncateSetter(100) },
    userAgent: { type: String, set: truncateSetter(300) },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

loginEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: LOGIN_EVENT_RETENTION_SECONDS });
loginEventSchema.index({ ip: 1, createdAt: -1 });

export const LoginEvent = mongoose.model<ILoginEvent>("LoginEvent", loginEventSchema);
