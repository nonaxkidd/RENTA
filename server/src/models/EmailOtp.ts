import mongoose, { Schema } from "mongoose";

export const EMAIL_OTP_PURPOSES = ["register", "reset", "email_change"] as const;
export type EmailOtpPurpose = (typeof EMAIL_OTP_PURPOSES)[number];

export interface IEmailOtp {
  email: string;
  purpose: EmailOtpPurpose;
  /** Set for "email_change": the code is bound to the signed-in user who asked for it. */
  userId?: mongoose.Types.ObjectId;
  codeHash: string;
  expiresAt: Date;
  attempts: number;
  createdAt: Date;
}

const emailOtpSchema = new Schema<IEmailOtp>(
  {
    email: { type: String, required: true, lowercase: true, trim: true, index: true },
    purpose: { type: String, enum: EMAIL_OTP_PURPOSES, required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User" },
    codeHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    attempts: { type: Number, default: 0, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

// Email-change codes are looked up per user.
emailOtpSchema.index({ userId: 1, purpose: 1, createdAt: -1 }, { partialFilterExpression: { userId: { $exists: true } } });
// Stale codes are removed a day after they expired.
emailOtpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 24 * 3600 });

export const EmailOtp = mongoose.model<IEmailOtp>("EmailOtp", emailOtpSchema);
