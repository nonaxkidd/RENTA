// Sign-in history (SPEC §4.1). LoginEvents are kept for 180 days (TTL index on the model).
import type { Request } from "express";
import mongoose from "mongoose";
import { LoginEvent, type LoginEventReason } from "../models/LoginEvent";
import type { UserRole } from "../models/User";
import { clientIp, clientUserAgent } from "../utils/requestInfo";

export interface LoginEventInput {
  /** The email as typed (stored lowercase, at most 254 characters). */
  email: string;
  /** The matching account, when one exists. */
  user?: { _id: mongoose.Types.ObjectId | string; defaultRole?: UserRole } | null;
  success: boolean;
  reason: LoginEventReason;
  req: Request;
}

/** Records one LoginEvent (ip and user agent from the request). Never throws. */
export async function recordLoginEvent(input: LoginEventInput): Promise<void> {
  try {
    const email = typeof input.email === "string" ? input.email.trim() : "";
    await LoginEvent.create({
      userId: input.user?._id ? new mongoose.Types.ObjectId(String(input.user._id)) : undefined,
      email: email || "(unknown)",
      role: input.user?.defaultRole,
      success: input.success,
      reason: input.reason,
      ip: clientIp(input.req),
      userAgent: clientUserAgent(input.req),
    });
  } catch (error) {
    console.error("Failed to record login event:", error);
  }
}

export interface PresentedLoginEvent {
  _id: mongoose.Types.ObjectId;
  success: boolean;
  reason: LoginEventReason;
  ip?: string;
  userAgent?: string;
  createdAt: Date;
}

/** The user's most recent sign-in attempts, newest first (GET /auth/login-history, data export). */
export async function recentLoginEvents(
  userId: mongoose.Types.ObjectId | string,
  limit = 50
): Promise<PresentedLoginEvent[]> {
  return LoginEvent.find({ userId: new mongoose.Types.ObjectId(String(userId)) })
    .sort({ createdAt: -1 })
    .limit(Math.min(Math.max(1, Math.floor(limit)), 200))
    .select("success reason ip userAgent createdAt")
    .lean<PresentedLoginEvent[]>();
}
