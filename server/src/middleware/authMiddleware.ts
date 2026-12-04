import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { Session, SESSION_ID_PATTERN } from "../models/Session";
import { User } from "../models/User";
import { effectivePermissions, type AdminPermission } from "../services/permissions";
import { getPlatformSettings } from "../services/platformSettings";
import { jwtSecret, revokeSession } from "../services/sessions";

type UserRole = "tenant" | "owner" | "admin" | "superadmin";

interface TokenPayload {
  userId?: unknown;
  role?: unknown;
  status?: unknown;
  sid?: unknown;
  iat?: unknown;
}

/** What `authenticate` puts on `req.auth`. */
export interface AuthContext {
  userId: string;
  role: UserRole;
  status: string;
  /** Current session id (SPEC §4.1). Always set by `authenticate`. */
  sid?: string;
  /** The account must choose a new password before using the app (SPEC §4.1). */
  mustChangePassword?: boolean;
  /** Effective admin permissions: all for super admins, the granted list for admins, [] otherwise. */
  permissions?: AdminPermission[];
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

/** lastSeenAt / lastActiveAt are written at most this often per session / user. */
const TOUCH_INTERVAL_MS = 60 * 1000;

const SESSION_ENDED = {
  message: "Your session has ended. Sign in again.",
  code: "SESSION_ENDED",
} as const;

/** Requests an account that must change its password may still make (method + path, no query). */
const PASSWORD_CHANGE_ALLOWED = new Set([
  "GET /api/v1/auth/me",
  "PATCH /api/v1/auth/password",
  "POST /api/v1/auth/logout",
  "GET /api/v1/me/preferences",
  "PATCH /api/v1/me/preferences",
]);

function allowedWhilePasswordChangeRequired(req: Request): boolean {
  const path = (req.originalUrl || req.url).split("?")[0].replace(/\/+$/, "");
  return PASSWORD_CHANGE_ALLOWED.has(`${req.method.toUpperCase()} ${path}`);
}

function isPrivileged(role: string): boolean {
  return role === "admin" || role === "superadmin";
}

export async function authenticate(
  req: Request,
  res: Response,
  next: NextFunction
) {
  // 1. Bearer token.
  const authorization = req.headers.authorization;
  if (!authorization?.startsWith("Bearer ")) {
    return res.status(401).json({
      message: "Authentication required",
    });
  }

  let payload: TokenPayload;
  try {
    const verified = jwt.verify(authorization.slice("Bearer ".length).trim(), jwtSecret());
    if (typeof verified !== "object" || verified === null) throw new Error("Unexpected token payload");
    payload = verified as TokenPayload;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("JWT_SECRET")) {
      console.error("Authentication error:", error);
      return res.status(500).json({ message: "Server error" });
    }
    return res.status(401).json({ message: "Invalid or expired token" });
  }

  try {
    // 2. The account.
    if (typeof payload.userId !== "string" || !mongoose.isValidObjectId(payload.userId)) {
      return res.status(401).json({ message: "Invalid or expired token" });
    }
    const user = await User.findById(payload.userId)
      .select("defaultRole status mustChangePassword sessionsValidAfter adminPermissions firstName lastName lastActiveAt")
      .lean();
    if (!user) {
      return res.status(401).json({ message: "Invalid or expired token" });
    }

    // 3. Deactivated and archived accounts are blocked (rejected/pending owners may still sign in).
    if (user.status === "suspended" || user.status === "archived") {
      return res.status(403).json({ message: "Account is not allowed to log in", code: "ACCOUNT_BLOCKED" });
    }

    // 4. Tokens from before server-side sessions carry no session id.
    const sid = typeof payload.sid === "string" ? payload.sid : "";
    if (!SESSION_ID_PATTERN.test(sid)) {
      return res.status(401).json(SESSION_ENDED);
    }

    // 5. The session must exist, belong to this account, and be neither revoked nor expired.
    const now = new Date();
    const session = await Session.findOne({ sid, userId: user._id })
      .select("sid createdAt lastSeenAt expiresAt revokedAt")
      .lean();
    if (!session || session.revokedAt || session.expiresAt.getTime() <= now.getTime()) {
      return res.status(401).json(SESSION_ENDED);
    }

    // 6. Idle timeout (0 = off).
    const settings = await getPlatformSettings();
    const idleMinutes = isPrivileged(user.defaultRole)
      ? settings.accountInactivity.adminSessionIdleTimeoutMinutes
      : settings.accountInactivity.sessionIdleTimeoutMinutes;
    if (idleMinutes > 0 && now.getTime() - new Date(session.lastSeenAt).getTime() > idleMinutes * 60 * 1000) {
      await revokeSession(sid, "idle");
      return res.status(401).json(SESSION_ENDED);
    }

    // 7. Every session started before "sign out everywhere" is over. JWT iat has second precision,
    //    so a token from the same second counts as issued after it (its session.createdAt decides).
    if (user.sessionsValidAfter) {
      const validAfter = new Date(user.sessionsValidAfter).getTime();
      const issuedAtSeconds = typeof payload.iat === "number" ? payload.iat : 0;
      const sessionCreated = session.createdAt ? new Date(session.createdAt).getTime() : 0;
      if (issuedAtSeconds < Math.floor(validAfter / 1000) || sessionCreated < validAfter) {
        return res.status(401).json(SESSION_ENDED);
      }
    }

    // 8. Remember activity, at most once a minute (fire-and-forget).
    if (now.getTime() - new Date(session.lastSeenAt).getTime() >= TOUCH_INTERVAL_MS) {
      Session.updateOne({ _id: session._id }, { $set: { lastSeenAt: now } }).catch((error) => {
        console.error("Failed to update session activity:", error);
      });
    }
    if (!user.lastActiveAt || now.getTime() - new Date(user.lastActiveAt).getTime() >= TOUCH_INTERVAL_MS) {
      User.updateOne({ _id: user._id }, { $set: { lastActiveAt: now } }, { timestamps: false }).catch((error) => {
        console.error("Failed to update account activity:", error);
      });
    }

    // 9. Request context.
    const mustChangePassword = Boolean(user.mustChangePassword);
    req.auth = {
      userId: user._id.toString(),
      role: user.defaultRole,
      status: user.status,
      sid,
      mustChangePassword,
      permissions: effectivePermissions(user),
    };

    // 10. Accounts that must choose a new password can only do that (plus a few reads).
    if (mustChangePassword && !allowedWhilePasswordChangeRequired(req)) {
      return res.status(403).json({
        message: "Choose a new password before continuing.",
        code: "PASSWORD_CHANGE_REQUIRED",
      });
    }

    next();
  } catch (error) {
    console.error("Authentication error:", error);
    return res.status(500).json({ message: "Failed to check your session." });
  }
}

export function requireRole(...roles: UserRole[]) {
  return (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    if (!req.auth) {
      return res.status(401).json({
        message: "Authentication required",
      });
    }

    const role = req.auth.role;
    const allowed = roles.includes(role) || (role === "superadmin" && roles.includes("admin"));

    if (!allowed) {
      return res.status(403).json({
        message: "You do not have permission",
      });
    }

    next();
  };
}

export function requireSuperadmin(req: Request, res: Response, next: NextFunction) {
  if (!req.auth) {
    return res.status(401).json({ message: "Authentication required" });
  }
  if (req.auth.role !== "superadmin") {
    return res.status(403).json({ message: "Only a superadmin can do this.", code: "SUPERADMIN_ONLY" });
  }
  next();
}

/**
 * Super admins always pass; admins need `permission` among their effective permissions
 * (`adminPermissions` undefined = all); every other role gets 403 PERMISSION_DENIED.
 * Use after `authenticate`.
 */
export function requirePermission(permission: AdminPermission) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.auth) {
      return res.status(401).json({ message: "Authentication required" });
    }
    if (req.auth.role === "superadmin") return next();
    if (req.auth.role !== "admin") {
      return res.status(403).json({ message: "You do not have permission", code: "PERMISSION_DENIED" });
    }
    try {
      let permissions = req.auth.permissions;
      if (!permissions) {
        const user = await User.findById(req.auth.userId).select("defaultRole adminPermissions").lean();
        permissions = effectivePermissions(user);
        req.auth.permissions = permissions;
      }
      if (!permissions.includes(permission)) {
        return res.status(403).json({ message: "You do not have permission", code: "PERMISSION_DENIED" });
      }
      next();
    } catch (error) {
      console.error("Failed to check permissions:", error);
      res.status(500).json({ message: "Failed to check permissions." });
    }
  };
}
