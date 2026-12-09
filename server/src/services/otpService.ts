import { createHash, randomInt, timingSafeEqual } from "crypto";
import mongoose from "mongoose";
import { EmailOtp, type EmailOtpPurpose } from "../models/EmailOtp";
import { sendGmail } from "./mailer";

const OTP_TTL_MS = 10 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;

type OtpPurpose = EmailOtpPurpose;
export type OtpOutcome = "ok" | "missing" | "expired" | "invalid";

export interface VerifyOtpOptions {
  /** Codes for "email_change" are bound to the signed-in user who asked for them. */
  userId?: mongoose.Types.ObjectId | string;
  /** Default true. With false a correct code is left in place; call consumeEmailOtp() afterwards. */
  consume?: boolean;
}

function hashCode(code: string): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error("JWT_SECRET is missing from .env");
  }
  return createHash("sha256").update(`${secret}:${code}`).digest("hex");
}

function codesMatch(storedHash: string, code: string): boolean {
  const actual = Buffer.from(hashCode(code));
  const expected = Buffer.from(storedHash);
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

/**
 * The codes a new request replaces (and whose cooldown applies). User-bound codes are scoped to the
 * user, so asking for a code for another address replaces the previous one and shares its cooldown.
 */
function otpScope(email: string, purpose: OtpPurpose, userId?: mongoose.Types.ObjectId | string) {
  return userId
    ? { purpose, userId: new mongoose.Types.ObjectId(String(userId)) }
    : { email, purpose };
}

async function issueEmailOtp(
  email: string,
  purpose: OtpPurpose,
  subject: string,
  textFor: (code: string) => string,
  userId?: mongoose.Types.ObjectId | string
): Promise<void> {
  const scope = otpScope(email, purpose, userId);
  const latest = await EmailOtp.findOne(scope).sort({ createdAt: -1 });

  if (latest && Date.now() - latest.createdAt.getTime() < RESEND_COOLDOWN_MS) {
    const error = new Error("Wait a minute before requesting another code.");
    error.name = "OtpCooldown";
    throw error;
  }

  const code = String(randomInt(100000, 1000000));

  await EmailOtp.deleteMany(scope);
  await EmailOtp.create({
    email,
    purpose,
    ...(userId ? { userId: new mongoose.Types.ObjectId(String(userId)) } : {}),
    codeHash: hashCode(code),
    expiresAt: new Date(Date.now() + OTP_TTL_MS),
    attempts: 0,
  });

  try {
    await sendGmail(email, subject, textFor(code));
  } catch (error) {
    const notConfigured = error instanceof Error && (error.name === "MailNotConfigured" || error.name === "GmailNotConfigured");
    const devFallback = process.env.NODE_ENV !== "production" && process.env.OTP_LOG_CODE === "true";
    if (notConfigured && devFallback) {
      console.log(`[RENTA] Email is not configured. OTP for ${email}: ${code}`);
      return;
    }
    await EmailOtp.deleteMany(scope);
    throw error;
  }
}

export function issueRegistrationOtp(email: string): Promise<void> {
  return issueEmailOtp(
    email,
    "register",
    "Your RENTA verification code",
    (code) => `Your RENTA verification code is ${code}. It expires in 10 minutes. If you did not create an account, ignore this email.`
  );
}

export function issuePasswordResetOtp(email: string): Promise<void> {
  return issueEmailOtp(
    email,
    "reset",
    "Reset your RENTA password",
    (code) => `Your RENTA password reset code is ${code}. It expires in 10 minutes. If you did not ask to reset your password, ignore this email.`
  );
}

/** Sends a code to the NEW address of a signed-in user who wants to change their email. */
export function issueEmailChangeOtp(newEmail: string, userId: mongoose.Types.ObjectId | string): Promise<void> {
  return issueEmailOtp(
    newEmail,
    "email_change",
    "Confirm your new RENTA email address",
    (code) => `Your RENTA email change code is ${code}. Enter it to use this address for your RENTA account. It expires in 10 minutes. If you did not ask for this, ignore this email.`,
    userId
  );
}

/** Deletes the codes of this email/purpose (and user, for user-bound codes). */
export async function consumeEmailOtp(email: string, purpose: OtpPurpose, userId?: mongoose.Types.ObjectId | string): Promise<void> {
  await EmailOtp.deleteMany(otpScope(email, purpose, userId));
}

export async function verifyEmailOtp(
  email: string,
  code: string,
  purpose: OtpPurpose,
  options: VerifyOtpOptions = {}
): Promise<OtpOutcome> {
  const { userId, consume = true } = options;
  const filter = userId
    ? { email, purpose, userId: new mongoose.Types.ObjectId(String(userId)) }
    : { email, purpose };
  const entry = await EmailOtp.findOne(filter).sort({ createdAt: -1 });

  if (!entry) return "missing";
  if (entry.expiresAt.getTime() < Date.now()) {
    await consumeEmailOtp(email, purpose, userId);
    return "expired";
  }
  if (entry.attempts >= MAX_ATTEMPTS) {
    await consumeEmailOtp(email, purpose, userId);
    return "expired";
  }

  if (!codesMatch(entry.codeHash, code)) {
    entry.attempts += 1;
    await entry.save();
    return "invalid";
  }

  if (consume) await consumeEmailOtp(email, purpose, userId);
  return "ok";
}

export function verifyRegistrationOtp(email: string, code: string) {
  return verifyEmailOtp(email, code, "register");
}

/** Checks (and consumes) an email-change code; only the user who requested it can use it. */
export function verifyEmailChangeOtp(newEmail: string, userId: mongoose.Types.ObjectId | string, code: string) {
  return verifyEmailOtp(newEmail, code, "email_change", { userId });
}
