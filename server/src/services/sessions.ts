// Server-side sessions (SPEC §4.1). The JWT carries only the session id (`sid`); the token itself
// is never stored. A session ends when it is revoked, when it expires, or after the idle timeout.
import { randomBytes } from "crypto";
import type { Request } from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { Session, type ISession, type SessionDocument, type SessionRevokeReason } from "../models/Session";
import { User, type UserRole, type UserStatus } from "../models/User";
import { clientIp, clientUserAgent } from "../utils/requestInfo";
import { getPlatformSettings } from "./platformSettings";

export { clientIp, clientUserAgent } from "../utils/requestInfo";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The account fields a session/JWT needs. A User document satisfies this. */
export interface SessionUser {
  _id: mongoose.Types.ObjectId | string;
  defaultRole: UserRole;
  status: UserStatus;
}

export interface RevokeAllOptions {
  /** Keep this session (the caller's current one). Without it, user.sessionsValidAfter is set to now. */
  exceptSid?: string;
  /** Who revoked them (stored as revokedBy). */
  by?: mongoose.Types.ObjectId | string;
}

/** A session as returned by listActiveSessions (lean). Never includes a JWT. */
export type LeanSession = ISession & { _id: mongoose.Types.ObjectId };

/** The JSON shape of a session in API responses (GET /auth/sessions, exports, security center). */
export interface PresentedSession {
  sid: string;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  ip?: string;
  userAgent?: string;
  current: boolean;
}

export function jwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error("JWT_SECRET is missing from .env");
  }
  return secret;
}

/** Filter for sessions that are neither revoked nor expired. */
export function activeSessionFilter(now = new Date()) {
  return { revokedAt: null, expiresAt: { $gt: now } };
}

/**
 * Creates a Session (random 32-hex sid, expiresAt = now + settings.accountInactivity.sessionLifetimeDays,
 * ip and user agent from the request).
 */
export async function createSession(user: SessionUser, req: Request): Promise<SessionDocument> {
  const settings = await getPlatformSettings();
  const lifetimeDays = settings.accountInactivity.sessionLifetimeDays;
  const now = new Date();
  return Session.create({
    userId: new mongoose.Types.ObjectId(String(user._id)),
    sid: randomBytes(16).toString("hex"),
    lastSeenAt: now,
    expiresAt: new Date(now.getTime() + lifetimeDays * DAY_MS),
    ip: clientIp(req),
    userAgent: clientUserAgent(req),
  });
}

/** Signs the JWT `{ userId, role, status, sid }`, expiring when the session expires. */
export function signSessionToken(user: SessionUser, session: Pick<ISession, "sid" | "expiresAt">): string {
  const expiresIn = Math.max(1, Math.floor((session.expiresAt.getTime() - Date.now()) / 1000));
  return jwt.sign(
    {
      userId: String(user._id),
      role: user.defaultRole,
      status: user.status,
      sid: session.sid,
    },
    jwtSecret(),
    { expiresIn }
  );
}

/** Revokes one session. Resolves true when an active session was revoked. */
export async function revokeSession(
  sid: string,
  reason: SessionRevokeReason,
  by?: mongoose.Types.ObjectId | string
): Promise<boolean> {
  if (typeof sid !== "string" || !sid) return false;
  const now = new Date();
  const result = await Session.updateOne(
    { sid, ...activeSessionFilter(now) },
    {
      $set: {
        revokedAt: now,
        revokedReason: reason,
        ...(by ? { revokedBy: new mongoose.Types.ObjectId(String(by)) } : {}),
      },
    }
  );
  return result.modifiedCount > 0;
}

/**
 * Revokes every active session of a user (except `exceptSid`). Without `exceptSid` it also sets
 * user.sessionsValidAfter = now so tokens without a session are rejected too. Resolves the number revoked.
 */
export async function revokeAllSessions(
  userId: mongoose.Types.ObjectId | string,
  reason: SessionRevokeReason,
  options: RevokeAllOptions = {}
): Promise<number> {
  const now = new Date();
  const ownerId = new mongoose.Types.ObjectId(String(userId));
  if (!options.exceptSid) {
    await User.updateOne({ _id: ownerId }, { $set: { sessionsValidAfter: now } }, { timestamps: false });
  }
  const result = await Session.updateMany(
    {
      userId: ownerId,
      ...activeSessionFilter(now),
      ...(options.exceptSid ? { sid: { $ne: options.exceptSid } } : {}),
    },
    {
      $set: {
        revokedAt: now,
        revokedReason: reason,
        ...(options.by ? { revokedBy: new mongoose.Types.ObjectId(String(options.by)) } : {}),
      },
    }
  );
  return result.modifiedCount;
}

/** The user's active sessions (not revoked, not expired), newest first. */
export async function listActiveSessions(userId: mongoose.Types.ObjectId | string): Promise<LeanSession[]> {
  return Session.find({ userId: new mongoose.Types.ObjectId(String(userId)), ...activeSessionFilter() })
    .sort({ createdAt: -1 })
    .lean<LeanSession[]>();
}

/** API shape of a session; `current` marks the caller's own session. Never contains a token. */
export function presentSession(
  session: Pick<ISession, "sid" | "createdAt" | "lastSeenAt" | "expiresAt" | "ip" | "userAgent">,
  currentSid?: string
): PresentedSession {
  return {
    sid: session.sid,
    createdAt: session.createdAt,
    lastSeenAt: session.lastSeenAt,
    expiresAt: session.expiresAt,
    ip: session.ip,
    userAgent: session.userAgent,
    current: Boolean(currentSid) && session.sid === currentSid,
  };
}
