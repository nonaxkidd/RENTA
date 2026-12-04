import mongoose, { Schema } from "mongoose";
import { ADMIN_PERMISSIONS, type AdminPermission } from "../services/permissions";

export type UserRole = "tenant" | "owner" | "admin" | "superadmin";
export type UserStatus = "pending" | "active" | "suspended" | "rejected" | "archived";

export const USER_ROLES = ["tenant", "owner", "admin", "superadmin"] as const satisfies readonly UserRole[];
export const USER_STATUSES = ["pending", "active", "suspended", "rejected", "archived"] as const satisfies readonly UserStatus[];

/** Avatar file names in storage/avatars: 32 lowercase hex characters plus .jpg, .png or .webp. */
export const AVATAR_KEY_PATTERN = /^[a-f0-9]{32}\.(jpg|png|webp)$/;

export interface IVerification {
  idDocumentUrl?: string;
  authorityDocumentUrl?: string;
  idDocumentKey?: string;
  idDocumentMime?: string;
  authorityDocumentKey?: string;
  authorityDocumentMime?: string;
  submittedAt?: Date;
  reviewedAt?: Date;
  reviewNote?: string;
  revisionRequested?: boolean;
  /** When an administrator approved the owner. */
  approvedAt?: Date;
  /** When an administrator rejected the owner (rejection is not a ban; they may resubmit). */
  rejectedAt?: Date;
  /** When the uploaded documents were deleted (they are purged on approval, SPEC §13.1). */
  documentsPurgedAt?: Date;
}

export interface IUser {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  passwordHash: string;
  defaultRole: UserRole;
  emailVerified: boolean;
  status: UserStatus;
  statusBeforeDeactivation?: UserStatus;
  statusBeforeArchive?: UserStatus;
  archivedAt?: Date;
  favorites: mongoose.Types.ObjectId[];
  history: { listing: mongoose.Types.ObjectId; viewedAt: Date }[];
  verification?: IVerification;
  /** The user must choose a new password before using the app (admin-created or reset accounts). */
  mustChangePassword?: boolean;
  passwordChangedAt?: Date;
  lastLoginAt?: Date;
  lastActiveAt?: Date;
  /** Tokens issued (JWT `iat`) before this moment are rejected. */
  sessionsValidAfter?: Date;
  /** File name in storage/avatars (see AVATAR_KEY_PATTERN). */
  avatarKey?: string;
  /** Only meaningful for role "admin"; undefined means every permission (legacy admins). */
  adminPermissions?: AdminPermission[];
  /** Who created the account (admin tools / server console). */
  createdBy?: mongoose.Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
}

const verificationSchema = new Schema<IVerification>(
  {
    idDocumentUrl: { type: String },
    authorityDocumentUrl: { type: String },
    idDocumentKey: { type: String },
    idDocumentMime: { type: String },
    authorityDocumentKey: { type: String },
    authorityDocumentMime: { type: String },
    submittedAt: { type: Date },
    reviewedAt: { type: Date },
    reviewNote: { type: String },
    revisionRequested: { type: Boolean },
    approvedAt: { type: Date },
    rejectedAt: { type: Date },
    documentsPurgedAt: { type: Date },
  },
  { _id: false }
);

const userSchema = new Schema<IUser>(
  {
    firstName: {
      type: String,
      required: true,
      trim: true,
    },

    lastName: {
      type: String,
      required: true,
      trim: true,
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },

    phone: {
      type: String,
      trim: true,
    },

    passwordHash: {
      type: String,
      required: true,
      select: false,
    },

    defaultRole: {
      type: String,
      enum: ["tenant", "owner", "admin", "superadmin"],
      required: true,
    },

    emailVerified: {
      type: Boolean,
      default: true,
    },

    status: {
      type: String,
      enum: ["pending", "active", "suspended", "rejected", "archived"],
      default: "active",
    },

    statusBeforeDeactivation: {
      type: String,
      enum: ["pending", "active", "suspended", "rejected", "archived"],
    },

    statusBeforeArchive: {
      type: String,
      enum: ["pending", "active", "suspended", "rejected", "archived"],
    },

    archivedAt: { type: Date },

    favorites: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "Listing" }],
      default: [],
    },

    history: {
      type: [
        {
          listing: { type: mongoose.Schema.Types.ObjectId, ref: "Listing" },
          viewedAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },

    verification: { type: verificationSchema },

    mustChangePassword: { type: Boolean, default: false },
    passwordChangedAt: { type: Date },
    lastLoginAt: { type: Date },
    lastActiveAt: { type: Date },
    sessionsValidAfter: { type: Date },
    avatarKey: { type: String, match: AVATAR_KEY_PATTERN },
    // `default: undefined` keeps the field absent unless a super admin sets it (absent = all permissions).
    adminPermissions: {
      type: [{ type: String, enum: [...ADMIN_PERMISSIONS] }],
      default: undefined,
    },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  {
    timestamps: true,
  }
);

export const User = mongoose.model<IUser>("User", userSchema);
