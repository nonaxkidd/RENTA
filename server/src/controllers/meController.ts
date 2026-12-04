// Handlers for /api/v1/me (SPEC §4.2): preferences, avatar, push subscriptions, data export, support requests.
// Every route is behind `authenticate` (routes/meRoutes.ts).
import type { Request, Response } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { Listing } from "../models/Listing";
import { LoginEvent } from "../models/LoginEvent";
import { Notification } from "../models/Notification";
import { OwnerReview } from "../models/OwnerReview";
import { Payment } from "../models/Payment";
import { PushSubscription } from "../models/PushSubscription";
import { Reservation } from "../models/Reservation";
import { Session } from "../models/Session";
import {
  ACCOUNT_REQUEST_TYPES,
  SUPPORT_REQUEST_TYPES,
  SupportRequest,
  UNRESOLVED_SUPPORT_STATUSES,
  type SupportRequestType,
} from "../models/SupportRequest";
import { User, type UserRole } from "../models/User";
import { notify } from "../services/notify";
import { hasPermission } from "../services/permissions";
import { getPlatformSettings } from "../services/platformSettings";
import { getPreferences, PreferencesValidationError, updatePreferences } from "../services/preferences";
import { presentUser } from "../services/presentUser";
import { getVapidPublicKey, isAllowedPushEndpoint, isPushConfigured, sendPushToUser } from "../services/webPush";
import { deleteAvatar, saveAvatar, sniffFile } from "../utils/files";
import { clientUserAgent } from "../utils/requestInfo";
import { firstIssueMessage } from "../utils/validation";

function authUserId(req: Request, res: Response): string | undefined {
  const userId = req.auth?.userId;
  if (!userId || !mongoose.isValidObjectId(userId)) {
    res.status(401).json({ message: "Authentication required" });
    return undefined;
  }
  return userId;
}

/* ====================================================================================
 * Preferences — GET/PATCH /me/preferences (reachable while a password change is required)
 * ==================================================================================== */

export async function getMyPreferences(req: Request, res: Response) {
  try {
    const userId = authUserId(req, res);
    if (!userId) return;
    res.json({ preferences: await getPreferences(userId) });
  } catch (error) {
    console.error("Failed to load preferences:", error);
    res.status(500).json({ message: "Failed to load your preferences." });
  }
}

export async function updateMyPreferences(req: Request, res: Response) {
  try {
    const userId = authUserId(req, res);
    if (!userId) return;
    // Validates (deep-partial, strict), saves only the given keys and keeps accountSecurity on.
    const preferences = await updatePreferences(userId, req.body ?? {});
    res.json({ preferences });
  } catch (error) {
    if (error instanceof PreferencesValidationError) {
      return res.status(error.status).json({ message: error.message, code: error.code });
    }
    console.error("Failed to save preferences:", error);
    res.status(500).json({ message: "Failed to save your preferences." });
  }
}

/* ====================================================================================
 * Avatar — POST/DELETE /me/avatar (multer + size limit come from uploadSingle in the route)
 * ==================================================================================== */

const PRESENT_FIELDS =
  "firstName lastName email phone defaultRole status emailVerified createdAt lastLoginAt mustChangePassword avatarKey adminPermissions";

export async function uploadAvatar(req: Request, res: Response) {
  try {
    const userId = authUserId(req, res);
    if (!userId) return;
    const file = req.file;
    if (!file?.buffer?.length) {
      return res.status(400).json({ message: "Choose a photo to upload.", code: "NO_FILE" });
    }
    const mime = sniffFile(file.buffer);
    if (mime !== "image/jpeg" && mime !== "image/png" && mime !== "image/webp") {
      return res.status(400).json({ message: "Profile photos must be JPEG, PNG or WebP images.", code: "INVALID_FILE_TYPE" });
    }

    const avatarKey = await saveAvatar(file.buffer, mime);
    let before;
    try {
      // Atomic swap: the returned document holds the previous photo, so concurrent uploads never leak files.
      before = await User.findByIdAndUpdate(userId, { $set: { avatarKey } }, { returnDocument: "before", runValidators: true })
        .select(PRESENT_FIELDS)
        .lean();
    } catch (error) {
      await deleteAvatar(avatarKey).catch(() => undefined);
      throw error;
    }
    if (!before) {
      await deleteAvatar(avatarKey).catch(() => undefined);
      return res.status(404).json({ message: "User not found." });
    }
    if (before.avatarKey && before.avatarKey !== avatarKey) {
      await deleteAvatar(before.avatarKey).catch((error) => console.error("Failed to delete the old profile photo:", error));
    }

    const user = presentUser({ ...before, avatarKey }, req);
    res.json({ message: "Profile photo updated.", avatarUrl: user.avatarUrl, user });
  } catch (error) {
    console.error("Failed to upload profile photo:", error);
    res.status(500).json({ message: "Failed to upload your profile photo." });
  }
}

export async function removeAvatar(req: Request, res: Response) {
  try {
    const userId = authUserId(req, res);
    if (!userId) return;
    const before = await User.findByIdAndUpdate(userId, { $unset: { avatarKey: 1 } }, { returnDocument: "before" })
      .select(PRESENT_FIELDS)
      .lean();
    if (!before) return res.status(404).json({ message: "User not found." });
    if (before.avatarKey) {
      await deleteAvatar(before.avatarKey).catch((error) => console.error("Failed to delete the profile photo:", error));
    }
    res.json({ message: "Profile photo removed.", user: presentUser({ ...before, avatarKey: undefined }, req) });
  } catch (error) {
    console.error("Failed to remove profile photo:", error);
    res.status(500).json({ message: "Failed to remove your profile photo." });
  }
}

/* ====================================================================================
 * Web push — /me/push/*
 * ==================================================================================== */

type PushAvailability = { configured: true } | { configured: false; reason: "platform_disabled" | "not_configured" };

async function pushAvailability(): Promise<PushAvailability> {
  const settings = await getPlatformSettings();
  if (!isPushConfigured()) return { configured: false, reason: "not_configured" };
  if (!settings.notifications.pushEnabled) return { configured: false, reason: "platform_disabled" };
  return { configured: true };
}

const PUSH_NOT_CONFIGURED = {
  message: "Push notifications are not available on this server right now.",
  code: "PUSH_NOT_CONFIGURED",
};

/** GET /me/push/public-key → { configured, publicKey? } (configured = VAPID env valid AND platform pushEnabled). */
export async function getPushPublicKey(_req: Request, res: Response) {
  try {
    const availability = await pushAvailability();
    if (!availability.configured) return res.json(availability);
    res.json({ configured: true, publicKey: getVapidPublicKey() });
  } catch (error) {
    console.error("Failed to read push configuration:", error);
    res.status(500).json({ message: "Failed to check push notifications." });
  }
}

const BASE64URL_KEY = /^[A-Za-z0-9_+/-]+={0,2}$/;
const ENDPOINT_MESSAGE = "The push subscription must use an https endpoint from a browser push service.";

const pushSubscriptionSchema = z.object({
  endpoint: z
    .string({ error: ENDPOINT_MESSAGE })
    .trim()
    .max(1000, { error: ENDPOINT_MESSAGE })
    .refine(isAllowedPushEndpoint, { error: ENDPOINT_MESSAGE }),
  keys: z.object(
    {
      p256dh: z.string({ error: "The push subscription key is missing." }).trim().min(1).max(200).regex(BASE64URL_KEY, {
        error: "The push subscription key is invalid.",
      }),
      auth: z.string({ error: "The push subscription secret is missing." }).trim().min(1).max(100).regex(BASE64URL_KEY, {
        error: "The push subscription secret is invalid.",
      }),
    },
    { error: "The push subscription keys are missing." }
  ),
  // PushSubscription.toJSON() also sends expirationTime; accepted and ignored.
  expirationTime: z.number().nullable().optional(),
});

/** Most browser subscriptions one account keeps; older ones are dropped. */
const MAX_PUSH_SUBSCRIPTIONS_PER_USER = 10;

/** POST /me/push/subscriptions { endpoint, keys:{p256dh,auth} } → upsert by endpoint for this user. */
export async function subscribePush(req: Request, res: Response) {
  try {
    const userId = authUserId(req, res);
    if (!userId) return;
    const parsed = pushSubscriptionSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ message: firstIssueMessage(parsed.error, "Invalid push subscription."), code: "INVALID_SUBSCRIPTION" });
    }
    if (!(await pushAvailability()).configured) return res.status(409).json(PUSH_NOT_CONFIGURED);

    const { endpoint, keys } = parsed.data;
    // The subscription belongs to the browser: if another account signed in on it before, it moves to this one.
    const update = { $set: { userId: new mongoose.Types.ObjectId(userId), keys, userAgent: clientUserAgent(req) } };
    try {
      await PushSubscription.findOneAndUpdate({ endpoint }, update, { upsert: true, runValidators: true });
    } catch (error) {
      if ((error as { code?: number })?.code !== 11000) throw error;
      await PushSubscription.updateOne({ endpoint }, update, { runValidators: true }); // lost an upsert race
    }

    const extra = await PushSubscription.find({ userId })
      .sort({ updatedAt: -1 })
      .skip(MAX_PUSH_SUBSCRIPTIONS_PER_USER)
      .select("_id")
      .lean();
    if (extra.length) await PushSubscription.deleteMany({ _id: { $in: extra.map((doc) => doc._id) } });

    res.status(201).json({ message: "Push notifications are on for this device." });
  } catch (error) {
    console.error("Failed to save push subscription:", error);
    res.status(500).json({ message: "Failed to turn on push notifications." });
  }
}

/** DELETE /me/push/subscriptions { endpoint } (also accepts ?endpoint=). */
export async function unsubscribePush(req: Request, res: Response) {
  try {
    const userId = authUserId(req, res);
    if (!userId) return;
    const fromBody = (req.body as { endpoint?: unknown } | undefined)?.endpoint;
    const fromQuery = req.query.endpoint;
    const raw = typeof fromBody === "string" ? fromBody : typeof fromQuery === "string" ? fromQuery : "";
    const endpoint = raw.trim();
    if (!endpoint || endpoint.length > 1000) {
      return res.status(400).json({ message: "Send the push subscription endpoint to remove.", code: "INVALID_SUBSCRIPTION" });
    }
    const result = await PushSubscription.deleteOne({ endpoint, userId });
    res.json({ message: "Push notifications are off for this device.", removed: result.deletedCount ?? 0 });
  } catch (error) {
    console.error("Failed to remove push subscription:", error);
    res.status(500).json({ message: "Failed to turn off push notifications." });
  }
}

const TEST_PUSH_COOLDOWN_MS = 10_000;
const lastTestPushAt = new Map<string, number>();

/** POST /me/push/test → pushes to the caller's own subscriptions → { sent, failed }. */
export async function sendTestPush(req: Request, res: Response) {
  try {
    const userId = authUserId(req, res);
    if (!userId) return;
    if (!(await pushAvailability()).configured) return res.status(409).json(PUSH_NOT_CONFIGURED);

    const now = Date.now();
    const last = lastTestPushAt.get(userId);
    if (last && now - last < TEST_PUSH_COOLDOWN_MS) {
      return res.status(429).json({ message: "Wait a few seconds before sending another test notification.", code: "TOO_MANY_REQUESTS" });
    }
    lastTestPushAt.set(userId, now);
    if (lastTestPushAt.size > 5000) {
      for (const [key, at] of lastTestPushAt) if (now - at >= TEST_PUSH_COOLDOWN_MS) lastTestPushAt.delete(key);
    }

    const { sent, failed, removed } = await sendPushToUser(userId);
    const message =
      sent > 0
        ? "Test notification sent."
        : failed > 0
          ? "The test notification could not be delivered. Turn push notifications off and on again on this device."
          : "No device has push notifications turned on for this account.";
    res.json({ message, sent, failed, removed });
  } catch (error) {
    console.error("Failed to send test push:", error);
    res.status(500).json({ message: "Failed to send a test notification." });
  }
}

/* ====================================================================================
 * Data export — GET /me/export (JSON attachment, no secrets)
 * ==================================================================================== */

type ListingSummary = { _id: mongoose.Types.ObjectId; title?: string; type?: string; barangay?: string; price?: number };

export async function exportMyData(req: Request, res: Response) {
  try {
    const userId = authUserId(req, res);
    if (!userId) return;
    // passwordHash is select:false; verification document keys/URLs are never copied below.
    const user = await User.findById(userId).lean();
    if (!user) return res.status(404).json({ message: "User not found." });

    const [preferences, settings, reservations, payments, ownListings, reviews, notifications, supportRequests, loginEvents, sessions] =
      await Promise.all([
        getPreferences(userId),
        getPlatformSettings(),
        Reservation.find({ tenantId: userId })
          .sort({ createdAt: -1 })
          .limit(500)
          .select(
            "unitId intendedMoveIn occupants expectedLengthOfStay requestedMoveOut notes queueStatus isActive ownerDecision ownerDecisionAt ownerResponse paymentDeadlineAt downPaymentAmount cancellationReason createdAt updatedAt"
          )
          .lean(),
        // No provider session ids, checkout URLs or internal notes.
        Payment.find({ tenantId: userId })
          .sort({ createdAt: -1 })
          .limit(500)
          .select("reservationId listingId amount currency provider status paidAt createdAt updatedAt")
          .lean(),
        Listing.find({ ownerId: userId }).sort({ createdAt: -1 }).limit(500).select("-__v -ownerId").lean(),
        OwnerReview.find({ tenantId: userId }).sort({ createdAt: -1 }).limit(500).select("listingId rating comment createdAt updatedAt").lean(),
        Notification.find({ userId }).sort({ createdAt: -1 }).limit(200).select("kind title body read createdAt -_id").lean(),
        SupportRequest.find({ userId })
          .sort({ createdAt: -1 })
          .limit(200)
          .select("type subject message pageUrl status resolutionNote handledAt createdAt updatedAt")
          .lean(),
        LoginEvent.find({ userId }).sort({ createdAt: -1 }).limit(50).select("success reason ip userAgent createdAt -_id").lean(),
        Session.find({ userId })
          .sort({ createdAt: -1 })
          .limit(100)
          .select("sid createdAt lastSeenAt expiresAt ip userAgent revokedAt revokedReason")
          .lean(),
      ]);

    const favoriteIds = (user.favorites ?? []).map(String);
    const history = user.history ?? [];
    const listingIds = new Set<string>([
      ...favoriteIds,
      ...history.map((entry) => String(entry.listing)),
      ...reservations.map((r) => String(r.unitId)),
      ...payments.map((p) => String(p.listingId)),
      ...reviews.map((r) => String(r.listingId)),
    ]);
    const listings = (await Listing.find({ _id: { $in: [...listingIds].filter((id) => mongoose.isValidObjectId(id)) } })
      .select("title type barangay price")
      .lean()) as ListingSummary[];
    const listingById = new Map(listings.map((listing) => [String(listing._id), listing]));
    const listingRef = (id: unknown) => {
      const listing = listingById.get(String(id));
      return listing
        ? { id: String(id), title: listing.title, type: listing.type, barangay: listing.barangay, price: listing.price }
        : { id: String(id), title: null, removed: true };
    };

    const verification = user.verification
      ? {
          submittedAt: user.verification.submittedAt,
          reviewedAt: user.verification.reviewedAt,
          reviewNote: user.verification.reviewNote,
          revisionRequested: user.verification.revisionRequested,
          approvedAt: user.verification.approvedAt,
          rejectedAt: user.verification.rejectedAt,
          documentsPurgedAt: user.verification.documentsPurgedAt,
          idDocumentOnFile: Boolean(user.verification.idDocumentKey || user.verification.idDocumentUrl),
          authorityDocumentOnFile: Boolean(user.verification.authorityDocumentKey || user.verification.authorityDocumentUrl),
        }
      : undefined;

    const data = {
      format: "renta-my-data",
      version: 1,
      exportedAt: new Date().toISOString(),
      platform: settings.branding.platformName,
      profile: {
        ...presentUser(user, req),
        updatedAt: user.updatedAt,
        lastActiveAt: user.lastActiveAt,
        passwordChangedAt: user.passwordChangedAt,
        ownerVerification: verification,
      },
      preferences,
      favorites: favoriteIds.map((id) => listingRef(id)),
      viewingHistory: history.map((entry) => ({ listing: listingRef(entry.listing), viewedAt: entry.viewedAt })),
      reservations: reservations.map(({ _id, unitId, ...rest }) => ({ id: String(_id), listing: listingRef(unitId), ...rest })),
      payments: payments.map(({ _id, listingId, reservationId, ...rest }) => ({
        id: String(_id),
        reservationId: String(reservationId),
        listing: listingRef(listingId),
        ...rest,
      })),
      listings: ownListings.map(({ _id, ...rest }) => ({ id: String(_id), ...rest })),
      reviewsWritten: reviews.map(({ _id, listingId, ...rest }) => ({ id: String(_id), listing: listingRef(listingId), ...rest })),
      notifications,
      supportRequests: supportRequests.map(({ _id, ...rest }) => ({ id: String(_id), ...rest })),
      loginHistory: loginEvents,
      // Session ids are left out on purpose; `current` marks the session that made this export.
      sessions: sessions.map(({ sid, createdAt, lastSeenAt, expiresAt, ip, userAgent, revokedAt, revokedReason }) => ({
        current: Boolean(req.auth?.sid) && sid === req.auth?.sid,
        createdAt,
        lastSeenAt,
        expiresAt,
        ip,
        userAgent,
        revokedAt,
        revokedReason,
      })),
    };

    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="renta-my-data.json"');
    res.setHeader("Cache-Control", "no-store");
    res.status(200).send(JSON.stringify(data, null, 2));
  } catch (error) {
    console.error("Failed to export user data:", error);
    res.status(500).json({ message: "Failed to export your data." });
  }
}

/* ====================================================================================
 * Support requests — GET/POST /me/support-requests
 * ==================================================================================== */

const TYPE_LABELS: Record<SupportRequestType, string> = {
  problem: "a problem report",
  question: "a question",
  account_deactivation: "an account deactivation request",
  account_deletion: "an account deletion request",
};

const DEFAULT_ACCOUNT_SUBJECTS: Partial<Record<SupportRequestType, string>> = {
  account_deactivation: "Account deactivation request",
  account_deletion: "Account deletion request",
};

const ROLE_LABELS: Record<UserRole, string> = { tenant: "tenant", owner: "owner", admin: "administrator", superadmin: "super admin" };

function isAccountRequestType(type: SupportRequestType): boolean {
  return (ACCOUNT_REQUEST_TYPES as readonly SupportRequestType[]).includes(type);
}

/** Keeps a relative app path or an http(s) URL (never javascript: etc.); anything else is dropped. */
function normalizePageUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed.slice(0, 300);
  try {
    const url = new URL(trimmed);
    return url.protocol === "http:" || url.protocol === "https:" ? trimmed.slice(0, 300) : undefined;
  } catch {
    return undefined;
  }
}

const createSupportRequestSchema = z
  .object({
    type: z.enum(SUPPORT_REQUEST_TYPES, { error: "Choose what your request is about." }),
    subject: z
      .string({ error: "Add a subject." })
      .trim()
      .max(120, { error: "Keep the subject to 120 characters or fewer." })
      .optional(),
    message: z
      .string({ error: "Describe your request." })
      .trim()
      .max(2000, { error: "Keep the message to 2,000 characters or fewer." })
      .optional(),
    pageUrl: z.unknown().optional().transform(normalizePageUrl),
  })
  .superRefine((value, ctx) => {
    // Account requests may come from a short confirmation dialog: subject and reason are optional there.
    if (isAccountRequestType(value.type)) return;
    if (!value.subject || value.subject.length < 3) {
      ctx.addIssue({ code: "custom", path: ["subject"], message: "Add a short subject (at least 3 characters)." });
    }
    if (!value.message || value.message.length < 10) {
      ctx.addIssue({ code: "custom", path: ["message"], message: "Describe your request in at least 10 characters." });
    }
  });

/** Most unresolved requests (any type) one account may have at once. */
const MAX_UNRESOLVED_SUPPORT_REQUESTS = 10;

const OWN_REQUEST_FIELDS = "-__v -handledBy";

/**
 * Notifies the administrators who handle support (admins with support.manage, and super admins).
 * Local helper until services/notify.ts offers notifyRole (SPEC §12). Never throws.
 */
async function notifySupportStaff(excludeUserId: string, title: string, body: string): Promise<number> {
  try {
    const staff = await User.find({
      _id: { $ne: excludeUserId },
      defaultRole: { $in: ["admin", "superadmin"] },
      status: { $nin: ["suspended", "archived"] },
    })
      .select("defaultRole adminPermissions")
      .lean();
    const recipients = staff.filter((member) => hasPermission(member, "support.manage"));
    await Promise.all(recipients.map((member) => notify(member._id, "support_new", title, body)));
    return recipients.length;
  } catch (error) {
    console.error("Failed to notify support staff:", error);
    return 0;
  }
}

/** GET /me/support-requests → { requests } (own, newest first). */
export async function listMySupportRequests(req: Request, res: Response) {
  try {
    const userId = authUserId(req, res);
    if (!userId) return;
    const requests = await SupportRequest.find({ userId }).sort({ createdAt: -1 }).limit(100).select(OWN_REQUEST_FIELDS).lean();
    res.json({ requests });
  } catch (error) {
    console.error("Failed to load support requests:", error);
    res.status(500).json({ message: "Failed to load your support requests." });
  }
}

/** POST /me/support-requests { type, subject, message, pageUrl? } → 201 { message, request }. */
export async function createSupportRequest(req: Request, res: Response) {
  try {
    const userId = authUserId(req, res);
    if (!userId) return;
    const parsed = createSupportRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ message: firstIssueMessage(parsed.error, "Check your request and try again.") });
    }
    const { type, pageUrl } = parsed.data;
    const accountRequest = isAccountRequestType(type);
    const subject = parsed.data.subject || DEFAULT_ACCOUNT_SUBJECTS[type] || "Support request";
    const message = parsed.data.message || "No reason given.";

    const user = await User.findById(userId).select("firstName lastName email defaultRole").lean();
    if (!user) return res.status(404).json({ message: "User not found." });

    const openAccountFilter = {
      userId: user._id,
      type: { $in: ACCOUNT_REQUEST_TYPES },
      status: { $in: UNRESOLVED_SUPPORT_STATUSES },
    };
    const accountRequestOpen = {
      message: "You already have an open account request. An administrator will review it soon.",
      code: "ACCOUNT_REQUEST_OPEN",
    };
    if (accountRequest && (await SupportRequest.exists(openAccountFilter))) {
      return res.status(409).json(accountRequestOpen);
    }
    const unresolved = await SupportRequest.countDocuments({ userId: user._id, status: { $in: UNRESOLVED_SUPPORT_STATUSES } });
    if (unresolved >= MAX_UNRESOLVED_SUPPORT_REQUESTS) {
      return res.status(429).json({
        message: "You have several open requests already. Please wait for an administrator to answer them.",
        code: "TOO_MANY_OPEN_REQUESTS",
      });
    }

    const userName = `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() || user.email;
    const created = await SupportRequest.create({
      userId: user._id,
      userRole: user.defaultRole,
      userName,
      userEmail: user.email,
      type,
      subject,
      message,
      pageUrl,
      userAgent: clientUserAgent(req),
      status: "open",
    });

    if (accountRequest) {
      // Two simultaneous submissions can both pass the check above: the oldest open one wins.
      const oldest = await SupportRequest.findOne(openAccountFilter).sort({ createdAt: 1, _id: 1 }).select("_id").lean();
      if (oldest && !oldest._id.equals(created._id)) {
        await SupportRequest.deleteOne({ _id: created._id });
        return res.status(409).json(accountRequestOpen);
      }
    }

    const shortSubject = subject.length > 80 ? `${subject.slice(0, 79)}…` : subject;
    await notifySupportStaff(
      userId,
      accountRequest ? "New account request" : "New support request",
      `${userName} (${ROLE_LABELS[user.defaultRole] ?? user.defaultRole}) sent ${TYPE_LABELS[type]}: "${shortSubject}"`
    );

    const { handledBy: _handledBy, __v: _version, ...request } = created.toObject();
    void _handledBy;
    void _version;
    res.status(201).json({
      message: accountRequest
        ? "Your request was sent. An administrator will review it and contact you."
        : "Thanks! Your request was sent to the RENTA team.",
      request,
    });
  } catch (error) {
    console.error("Failed to create support request:", error);
    res.status(500).json({ message: "Failed to send your request." });
  }
}
