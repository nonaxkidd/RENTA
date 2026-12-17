import { Request, Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";

import { SESSION_ID_PATTERN } from "../models/Session";
import { User, type IVerification, type UserRole } from "../models/User";
import { emailSchema, gmailSchema, phoneSchema } from "../utils/contact";
import {
  consumeEmailOtp,
  issueEmailChangeOtp,
  issuePasswordResetOtp,
  issueRegistrationOtp,
  verifyEmailChangeOtp,
  verifyEmailOtp,
  verifyRegistrationOtp,
} from "../services/otpService";
import { getPlatformSettings } from "../services/platformSettings";
import { presentUser, type PresentableUser } from "../services/presentUser";
import {
  activeSessionFilter,
  createSession,
  listActiveSessions,
  presentSession,
  revokeAllSessions,
  revokeSession,
  jwtSecret,
  signSessionToken,
  type SessionUser,
} from "../services/sessions";
import { recentLoginEvents, recordLoginEvent } from "../services/securityEvents";
import { notify } from "../services/notify";
import { sendGmail } from "../services/mailer";
import { Session } from "../models/Session";

const MAX_PASSWORD_LENGTH = 72;

/** Minimum password length for this role (platform security settings). */
async function minPasswordLengthFor(role: UserRole | string): Promise<number> {
  const { security } = await getPlatformSettings();
  return role === "admin" || role === "superadmin" ? security.adminMinPasswordLength : security.minPasswordLength;
}

function passwordLengthError(password: string, min: number): string | null {
  if (password.length < min) return `Password must be at least ${min} characters.`;
  if (password.length > MAX_PASSWORD_LENGTH) return `Password must be at most ${MAX_PASSWORD_LENGTH} characters.`;
  return null;
}

function isBlockedStatus(status: string): boolean {
  return status === "suspended" || status === "archived";
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === 11000;
}

/**
 * Starts a server-side session for a signed-in account: Session row, JWT `{ userId, role, status, sid }`
 * and lastLoginAt. Returns the `token` and `user` fields of the login response.
 */
async function startSignedInSession(user: SessionUser & PresentableUser, req: Request) {
  const session = await createSession(user, req);
  const token = signSessionToken(user, session);
  const lastLoginAt = new Date();
  await User.updateOne({ _id: user._id }, { $set: { lastLoginAt } }, { timestamps: false });
  user.lastLoginAt = lastLoginAt;
  return { token, user: presentUser(user, req) };
}

// register logic
const registerSchema = z.object({
  firstName: z.string().min(2),
  lastName: z.string().min(2),
  email: gmailSchema,
  phone: phoneSchema,
  password: z.string().min(8),
  role: z.enum(["tenant", "owner"]),
});

const otpSchema = z.object({
  email: gmailSchema,
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code from Gmail."),
});

export async function register(req: Request, res: Response) {
  try {
    const result = registerSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        message: "Invalid registration information",
        errors: result.error.flatten(),
      });
    }

    const {
      firstName,
      lastName,
      email,
      phone,
      password,
      role,
    } = result.data;

    const lengthError = passwordLengthError(password, await minPasswordLengthFor(role));
    if (lengthError) {
      return res.status(400).json({ message: lengthError });
    }

    const existingUser = await User.findOne({ email });
    const passwordHash = await bcrypt.hash(password, 12);

    if (existingUser?.emailVerified !== false && existingUser) {
      return res.status(409).json({
        message: "Email is already registered",
      });
    }

    const user = existingUser
      ? existingUser
      : new User({ email, defaultRole: role });

    user.firstName = firstName;
    user.lastName = lastName;
    user.phone = phone;
    user.passwordHash = passwordHash;
    user.defaultRole = role;
    user.emailVerified = false;
    // Both roles stay pending until the Gmail code is confirmed.
    // Owners stay pending after that until document review.
    user.status = "pending";
    await user.save();

    try {
      await issueRegistrationOtp(email);
    } catch (error) {
      const cooldown = error instanceof Error && error.name === "OtpCooldown";
      return res.status(cooldown ? 429 : 502).json({
        message: error instanceof Error ? error.message : "Could not send the Gmail verification code.",
        needsOtp: true,
        email,
      });
    }

    return res.status(201).json({
      message: "Check your Gmail for a 6-digit verification code.",
      needsOtp: true,
      email,
    });
  } catch (error) {
    console.error("Registration error:", error);

    return res.status(500).json({
      message: "Server error",
    });
  }
}

function cleanEmail(value: unknown) {
  if (typeof value !== "string") return value;
  return value.replace(/[​-‍﻿ ]/g, "").trim().toLowerCase();
}

function rejectLogin(res: Response, email: string, reason: "account" | "password") {
  if (process.env.NODE_ENV !== "production") {
    console.info(`Login rejected for ${email}: ${reason === "account" ? "no account" : "password"}`);
  }
  return res.status(401).json({
    message: "Invalid email or password",
  });
}

// login logic
const loginSchema = z.object({
  email: z.preprocess(cleanEmail, z.string().email()),
  password: z.string().min(1),
});

export async function login(req: Request, res: Response) {
  try {
    const result = loginSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        message: "Invalid login information",
      });
    }

    const { email, password } = result.data;

    // Find the user and include passwordHash
    const user = await User.findOne({
      email: email.toLowerCase(),
    }).select("+passwordHash");

    if (!user) {
      await recordLoginEvent({ email, user: null, success: false, reason: "no_account", req });
      return rejectLogin(res, email, "account");
    }

    // Compare entered password with hashed password
    const normalizedPassword = password.replace(/[​-‍﻿]/g, "").replace(/ /g, " ").trim();
    let passwordMatches = await bcrypt.compare(password, user.passwordHash);
    if (!passwordMatches && normalizedPassword !== password) {
      passwordMatches = await bcrypt.compare(normalizedPassword, user.passwordHash);
    }

    if (!passwordMatches) {
      await recordLoginEvent({ email, user, success: false, reason: "bad_password", req });
      return rejectLogin(res, email, "password");
    }

    if (user.emailVerified === false) {
      await recordLoginEvent({ email, user, success: false, reason: "unverified", req });
      return res.status(403).json({
        message: "Verify the code sent to your Gmail before logging in.",
        needsOtp: true,
      });
    }

    // Only deactivated and archived accounts are blocked. Rejected owners may sign in, see the
    // reason and resubmit; pending owners may sign in to submit their documents.
    if (isBlockedStatus(user.status)) {
      await recordLoginEvent({ email, user, success: false, reason: "blocked", req });
      return res.status(403).json({
        message: "Account is not allowed to log in",
        code: "ACCOUNT_BLOCKED",
      });
    }

    const signedIn = await startSignedInSession(user, req);
    await recordLoginEvent({ email, user, success: true, reason: "ok", req });

    return res.status(200).json({
      message: "Login successful",
      ...signedIn,
    });
  } catch (error) {
    console.error("Login error:", error);

    return res.status(500).json({
      message: "Server error",
    });
  }
}

export async function verifyOtp(req: Request, res: Response) {
  try {
    const result = otpSchema.safeParse(req.body);
    if (!result.success) {
      return res.status(400).json({
        message: result.error.issues[0]?.message ?? "Invalid verification code.",
      });
    }

    const { email, code } = result.data;
    const outcome = await verifyRegistrationOtp(email, code);

    if (outcome === "missing" || outcome === "expired") {
      return res.status(400).json({ message: "That code has expired. Request a new one." });
    }
    if (outcome === "invalid") {
      return res.status(400).json({ message: "That code is incorrect." });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(404).json({ message: "Account not found." });
    }

    user.emailVerified = true;
    // Tenants become active. Owners stay pending until an administrator checks their papers.
    if (user.defaultRole === "tenant" && user.status === "pending") {
      user.status = "active";
    }
    await user.save();

    if (isBlockedStatus(user.status)) {
      await recordLoginEvent({ email, user, success: false, reason: "blocked", req });
      return res.status(403).json({ message: "Account is not allowed to log in", code: "ACCOUNT_BLOCKED" });
    }

    const signedIn = await startSignedInSession(user, req);
    await recordLoginEvent({ email, user, success: true, reason: "ok", req });

    return res.json({
      message: user.defaultRole === "owner"
        ? "Gmail verified. Submit your documents so an administrator can confirm you own or manage the property."
        : "Gmail verified. You can now sign in.",
      ...signedIn,
    });
  } catch (error) {
    console.error("OTP verification error:", error);
    return res.status(500).json({ message: "Server error" });
  }
}

export async function resendOtp(req: Request, res: Response) {
  try {
    const result = z.object({ email: gmailSchema }).safeParse(req.body);
    if (!result.success) {
      return res.status(400).json({ message: "Enter the Gmail address you registered with." });
    }

    const user = await User.findOne({ email: result.data.email });
    if (!user || user.emailVerified !== false) {
      return res.json({ message: "If that Gmail address is waiting for a code, a new one has been sent." });
    }

    await issueRegistrationOtp(user.email);
    return res.json({ message: "A new code was sent to your Gmail." });
  } catch (error) {
    const cooldown = error instanceof Error && error.name === "OtpCooldown";
    console.error("OTP resend error:", error);
    return res.status(cooldown ? 429 : 502).json({
      message: error instanceof Error ? error.message : "Could not send the code.",
    });
  }
}

const RESET_MESSAGE = "If that email is registered, we sent a 6-digit code. It expires in 10 minutes.";

export async function forgotPassword(req: Request, res: Response) {
  try {
    const result = z.object({ email: z.string().trim().toLowerCase().email("Enter a valid email address.") }).safeParse(req.body);
    if (!result.success) {
      return res.status(400).json({ message: "Enter a valid email address." });
    }

    const user = await User.findOne({ email: result.data.email });
    if (user) {
      try {
        await issuePasswordResetOtp(user.email);
      } catch (error) {
        const cooldown = error instanceof Error && error.name === "OtpCooldown";
        if (!cooldown) console.error("Password reset email failed:", error);
      }
    }

    return res.json({ message: RESET_MESSAGE });
  } catch (error) {
    console.error("Forgot password error:", error);
    return res.status(500).json({ message: "Server error" });
  }
}

export async function verifyResetCode(req: Request, res: Response) {
  try {
    const result = z.object({
      email: z.string().trim().toLowerCase().email("Enter a valid email address."),
      code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code."),
    }).safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({ message: result.error.issues[0]?.message ?? "Invalid reset request." });
    }

    const { email, code } = result.data;
    const outcome = await verifyEmailOtp(email, code, "reset", { consume: false });
    if (outcome !== "ok") {
      return res.status(400).json({ message: "That code is incorrect or has expired." });
    }

    const resetToken = jwt.sign({ purpose: "password_reset", email, code }, jwtSecret(), { expiresIn: "10m" });
    return res.json({ resetToken, message: "Code confirmed. Choose a new password." });
  } catch (error) {
    console.error("Verify reset code error:", error);
    return res.status(500).json({ message: "Server error" });
  }
}

function resetCredentialsFromBody(body: unknown): { email: string; code: string; password: string } | { error: string } {
  const withToken = z.object({
    resetToken: z.string().min(1),
    password: z.string().min(8, "Password must be at least 8 characters.").max(MAX_PASSWORD_LENGTH),
  }).safeParse(body);

  if (withToken.success) {
    try {
      const payload = jwt.verify(withToken.data.resetToken, jwtSecret()) as {
        purpose?: string;
        email?: string;
        code?: string;
      };
      if (payload.purpose !== "password_reset" || typeof payload.email !== "string" || typeof payload.code !== "string") {
        return { error: "That reset step expired. Request a new code." };
      }
      return { email: payload.email, code: payload.code, password: withToken.data.password };
    } catch {
      return { error: "That reset step expired. Request a new code." };
    }
  }

  const withCode = z.object({
    email: z.string().trim().toLowerCase().email("Enter a valid email address."),
    code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code."),
    password: z.string().min(8, "Password must be at least 8 characters.").max(MAX_PASSWORD_LENGTH),
  }).safeParse(body);

  if (!withCode.success) {
    return { error: withCode.error.issues[0]?.message ?? "Invalid reset request." };
  }
  return withCode.data;
}

export async function resetPassword(req: Request, res: Response) {
  try {
    const parsed = resetCredentialsFromBody(req.body);
    if ("error" in parsed) {
      return res.status(400).json({ message: parsed.error });
    }

    const { email, code, password } = parsed;

    // The tenant/owner minimum applies to everyone before the code is checked (reveals nothing
    // about the account); the stricter admin minimum only once the code proved mailbox access.
    const baseLengthError = passwordLengthError(password, await minPasswordLengthFor("tenant"));
    if (baseLengthError) {
      return res.status(400).json({ message: baseLengthError });
    }

    const outcome = await verifyEmailOtp(email, code, "reset", { consume: false });
    if (outcome !== "ok") {
      return res.status(400).json({ message: "That code is incorrect or has expired." });
    }

    const user = await User.findOne({ email }).select("+passwordHash");
    if (!user) {
      await consumeEmailOtp(email, "reset");
      return res.status(400).json({ message: "That code is incorrect or has expired." });
    }

    const roleLengthError = passwordLengthError(password, await minPasswordLengthFor(user.defaultRole));
    if (roleLengthError) {
      // The code stays valid so the user can retry with a longer password.
      return res.status(400).json({ message: roleLengthError });
    }

    await consumeEmailOtp(email, "reset");
    user.passwordHash = await bcrypt.hash(password, 12);
    user.passwordChangedAt = new Date();
    user.mustChangePassword = false;
    await user.save();
    await revokeAllSessions(user._id, "password_change");
    await notify(
      user._id,
      "account_security",
      "Password reset",
      "Your password was reset with a code sent to your email, and every device was signed out. If this wasn't you, contact support right away."
    );
    return res.json({ message: "If the code was correct, your password was updated." });
  } catch (error) {
    console.error("Reset password error:", error);
    return res.status(500).json({ message: "Server error" });
  }
}

/* ====================================================================================
 * Signed-in account (all roles)
 * ==================================================================================== */

/** Owner verification summary for GET /auth/me (like /verification/me, without document links). */
function verificationSummary(verification: IVerification | undefined | null, status: string, allowResubmission: boolean) {
  return {
    status,
    submittedAt: verification?.submittedAt,
    reviewedAt: verification?.reviewedAt,
    reviewNote: verification?.reviewNote,
    revisionRequested: verification?.revisionRequested,
    approvedAt: verification?.approvedAt,
    rejectedAt: verification?.rejectedAt,
    documentsPurgedAt: verification?.documentsPurgedAt,
    hasIdDocument: Boolean(verification?.idDocumentKey || verification?.idDocumentUrl),
    hasAuthorityDocument: Boolean(verification?.authorityDocumentKey || verification?.authorityDocumentUrl),
    canResubmit: status === "rejected" ? allowResubmission : status === "pending",
  };
}

export async function logout(req: Request, res: Response) {
  try {
    if (req.auth?.sid) await revokeSession(req.auth.sid, "logout", req.auth.userId);
    return res.json({ message: "Signed out." });
  } catch (error) {
    console.error("Logout error:", error);
    return res.status(500).json({ message: "Server error" });
  }
}

export async function getMe(req: Request, res: Response) {
  try {
    const user = await User.findById(req.auth?.userId).lean();
    if (!user) return res.status(401).json({ message: "Authentication required" });

    if (user.defaultRole === "owner") {
      const settings = await getPlatformSettings();
      return res.json({
        user: presentUser(user, req),
        verification: verificationSummary(
          user.verification,
          user.status,
          settings.documentVerification.allowResubmissionAfterRejection
        ),
      });
    }
    return res.json({ user: presentUser(user, req) });
  } catch (error) {
    console.error("Failed to load the signed-in account:", error);
    return res.status(500).json({ message: "Server error" });
  }
}

export async function updateProfile(req: Request, res: Response) {
  try {
    const parsed = z.object({
      firstName: z.string().trim().min(1, "First name is required.").max(60),
      lastName: z.string().trim().min(1, "Last name is required.").max(60),
      phone: phoneSchema,
    }).safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Invalid profile." });
    }

    const user = await User.findById(req.auth?.userId);
    if (!user) return res.status(401).json({ message: "Authentication required" });

    user.firstName = parsed.data.firstName;
    user.lastName = parsed.data.lastName;
    user.phone = parsed.data.phone;
    await user.save();

    res.json({
      message: "Profile updated.",
      user: presentUser(user, req),
    });
  } catch (error) {
    console.error("Profile update error:", error);
    res.status(500).json({ message: "Server error" });
  }
}

export async function changePassword(req: Request, res: Response) {
  try {
    const parsed = z.object({
      currentPassword: z.string().min(1, "Enter your current password."),
      newPassword: z.string().min(1, "Enter a new password."),
    }).safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Invalid password change." });
    }

    const user = await User.findById(req.auth?.userId).select("+passwordHash");
    if (!user) return res.status(401).json({ message: "Authentication required" });

    const matches = await bcrypt.compare(parsed.data.currentPassword, user.passwordHash);
    if (!matches) return res.status(403).json({ message: "The current password is incorrect." });

    const { newPassword } = parsed.data;
    const lengthError = passwordLengthError(newPassword, await minPasswordLengthFor(user.defaultRole));
    if (lengthError) return res.status(400).json({ message: lengthError });
    if (await bcrypt.compare(newPassword, user.passwordHash)) {
      return res.status(400).json({ message: "Choose a password that is different from your current one." });
    }

    user.passwordHash = await bcrypt.hash(newPassword, 12);
    user.passwordChangedAt = new Date();
    user.mustChangePassword = false;
    await user.save();

    await revokeAllSessions(user._id, "password_change", { exceptSid: req.auth?.sid, by: user._id });
    await notify(
      user._id,
      "account_security",
      "Password changed",
      "Your password was changed and your other devices were signed out. If this wasn't you, reset your password right away and contact support."
    );

    res.json({ message: "Password updated.", user: presentUser(user, req) });
  } catch (error) {
    console.error("Password change error:", error);
    res.status(500).json({ message: "Server error" });
  }
}

/* ---------- Email change (code sent to the NEW address, bound to this user) ---------- */

export async function requestEmailChange(req: Request, res: Response) {
  try {
    const parsed = z.object({
      newEmail: emailSchema,
      currentPassword: z.string().min(1, "Enter your current password."),
    }).safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Invalid email change." });
    }

    const user = await User.findById(req.auth?.userId).select("+passwordHash");
    if (!user) return res.status(401).json({ message: "Authentication required" });

    const { newEmail, currentPassword } = parsed.data;
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
      return res.status(403).json({ message: "The current password is incorrect." });
    }
    if ((user.defaultRole === "tenant" || user.defaultRole === "owner") && !newEmail.endsWith("@gmail.com")) {
      return res.status(400).json({ message: "Use a Gmail address, like name@gmail.com." });
    }
    if (newEmail === user.email) {
      return res.status(400).json({ message: "That is already your email address." });
    }
    if (await User.exists({ email: newEmail, _id: { $ne: user._id } })) {
      return res.status(409).json({ message: "That email address is already used by another account." });
    }

    try {
      await issueEmailChangeOtp(newEmail, user._id);
    } catch (error) {
      const cooldown = error instanceof Error && error.name === "OtpCooldown";
      if (!cooldown) console.error("Email change code failed:", error);
      return res.status(cooldown ? 429 : 502).json({
        message: error instanceof Error ? error.message : "Could not send the code.",
      });
    }

    return res.json({ message: `We sent a 6-digit code to ${newEmail}. It expires in 10 minutes.` });
  } catch (error) {
    console.error("Email change request error:", error);
    return res.status(500).json({ message: "Server error" });
  }
}

export async function confirmEmailChange(req: Request, res: Response) {
  try {
    const parsed = z.object({
      newEmail: emailSchema,
      code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code."),
    }).safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Invalid email change." });
    }

    const userId = req.auth?.userId;
    if (!userId) return res.status(401).json({ message: "Authentication required" });
    const { newEmail, code } = parsed.data;

    const outcome = await verifyEmailChangeOtp(newEmail, userId, code);
    if (outcome === "missing" || outcome === "expired") {
      return res.status(400).json({ message: "That code has expired. Request a new one." });
    }
    if (outcome === "invalid") {
      return res.status(400).json({ message: "That code is incorrect." });
    }

    const user = await User.findById(userId);
    if (!user) return res.status(401).json({ message: "Authentication required" });
    if (await User.exists({ email: newEmail, _id: { $ne: user._id } })) {
      return res.status(409).json({ message: "That email address is already used by another account." });
    }

    const oldEmail = user.email;
    user.email = newEmail;
    user.emailVerified = true;
    try {
      await user.save();
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        return res.status(409).json({ message: "That email address is already used by another account." });
      }
      throw error;
    }

    await revokeAllSessions(user._id, "email_change", { exceptSid: req.auth?.sid, by: user._id });
    await notify(
      user._id,
      "account_security",
      "Email address changed",
      `Your sign-in email is now ${newEmail}. Your other devices were signed out. If this wasn't you, contact support right away.`
    );
    if (oldEmail !== newEmail) {
      sendGmail(
        oldEmail,
        "Your RENTA email address was changed",
        `The email address of your RENTA account was changed to ${newEmail}. If you did not do this, contact RENTA support right away.`
      ).catch((error) => {
        if (!(error instanceof Error && error.name === "GmailNotConfigured")) {
          console.error("Failed to email the previous address:", error);
        }
      });
    }

    return res.json({ message: "Email address updated.", user: presentUser(user, req) });
  } catch (error) {
    console.error("Email change confirm error:", error);
    return res.status(500).json({ message: "Server error" });
  }
}

/* ---------- Sessions and sign-in history ---------- */

export async function listSessions(req: Request, res: Response) {
  try {
    const userId = req.auth?.userId;
    if (!userId) return res.status(401).json({ message: "Authentication required" });
    const sessions = await listActiveSessions(userId);
    return res.json({ sessions: sessions.map((session) => presentSession(session, req.auth?.sid)) });
  } catch (error) {
    console.error("Failed to list sessions:", error);
    return res.status(500).json({ message: "Failed to load your sessions." });
  }
}

export async function revokeOwnSession(req: Request, res: Response) {
  try {
    const userId = req.auth?.userId;
    if (!userId) return res.status(401).json({ message: "Authentication required" });
    const sid = String(req.params.sid ?? "");
    if (!SESSION_ID_PATTERN.test(sid)) {
      return res.status(400).json({ message: "Invalid session." });
    }

    const owned = await Session.exists({ sid, userId, ...activeSessionFilter() });
    if (!owned) return res.status(404).json({ message: "Session not found." });

    const current = sid === req.auth?.sid;
    await revokeSession(sid, current ? "logout" : "other_devices", userId);
    return res.json({ message: current ? "Signed out." : "That device was signed out.", current });
  } catch (error) {
    console.error("Failed to revoke session:", error);
    return res.status(500).json({ message: "Failed to sign out that session." });
  }
}

export async function revokeOtherSessions(req: Request, res: Response) {
  try {
    const userId = req.auth?.userId;
    if (!userId) return res.status(401).json({ message: "Authentication required" });
    const revoked = await revokeAllSessions(userId, "other_devices", { exceptSid: req.auth?.sid, by: userId });
    return res.json({
      message: revoked === 0
        ? "No other devices were signed in."
        : `Signed out ${revoked} other ${revoked === 1 ? "device" : "devices"}.`,
      revoked,
    });
  } catch (error) {
    console.error("Failed to revoke other sessions:", error);
    return res.status(500).json({ message: "Failed to sign out your other devices." });
  }
}

export async function loginHistory(req: Request, res: Response) {
  try {
    const userId = req.auth?.userId;
    if (!userId) return res.status(401).json({ message: "Authentication required" });
    return res.json({ events: await recentLoginEvents(userId, 50) });
  } catch (error) {
    console.error("Failed to load sign-in history:", error);
    return res.status(500).json({ message: "Failed to load your sign-in history." });
  }
}
