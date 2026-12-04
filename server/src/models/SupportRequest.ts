import mongoose, { Schema } from "mongoose";
import { USER_ROLES, type UserRole } from "./User";
import { emailSetter, truncateSetter } from "../utils/strings";

export const SUPPORT_REQUEST_TYPES = ["problem", "question", "account_deactivation", "account_deletion"] as const;
export type SupportRequestType = (typeof SUPPORT_REQUEST_TYPES)[number];

/** Types a user may only have one unresolved request of at a time (409 on a second one). */
export const ACCOUNT_REQUEST_TYPES = ["account_deactivation", "account_deletion"] as const satisfies readonly SupportRequestType[];

export const SUPPORT_REQUEST_STATUSES = ["open", "in_progress", "resolved", "declined"] as const;
export type SupportRequestStatus = (typeof SUPPORT_REQUEST_STATUSES)[number];

/** Statuses that still need an administrator. */
export const UNRESOLVED_SUPPORT_STATUSES = ["open", "in_progress"] as const satisfies readonly SupportRequestStatus[];

export interface ISupportRequest {
  userId: mongoose.Types.ObjectId;
  userRole: UserRole;
  userName: string;
  userEmail: string;
  type: SupportRequestType;
  subject: string;
  message: string;
  pageUrl?: string;
  userAgent?: string;
  status: SupportRequestStatus;
  resolutionNote?: string;
  handledBy?: mongoose.Types.ObjectId;
  handledByName?: string;
  handledAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

const supportRequestSchema = new Schema<ISupportRequest>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    userRole: { type: String, enum: USER_ROLES, required: true },
    userName: { type: String, required: true, set: truncateSetter(200) },
    userEmail: { type: String, required: true, set: emailSetter(254) },
    type: { type: String, enum: SUPPORT_REQUEST_TYPES, required: true },
    subject: { type: String, required: true, trim: true, maxlength: 120 },
    message: { type: String, required: true, trim: true, maxlength: 2000 },
    pageUrl: { type: String, trim: true, maxlength: 300 },
    userAgent: { type: String, set: truncateSetter(300) },
    status: { type: String, enum: SUPPORT_REQUEST_STATUSES, default: "open", required: true },
    resolutionNote: { type: String, trim: true, maxlength: 1000 },
    handledBy: { type: Schema.Types.ObjectId, ref: "User" },
    handledByName: { type: String, set: truncateSetter(200) },
    handledAt: { type: Date },
  },
  { timestamps: true }
);

supportRequestSchema.index({ userId: 1, createdAt: -1 });
supportRequestSchema.index({ status: 1, createdAt: -1 });

export const SupportRequest = mongoose.model<ISupportRequest>("SupportRequest", supportRequestSchema);
