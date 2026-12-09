import { Request, Response } from "express";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { z } from "zod";
import { User } from "../models/User";
import type { IVerification, UserRole, UserStatus } from "../models/User";
import { Listing } from "../models/Listing";
import { AuditLog } from "../models/AuditLog";
import { Reservation } from "../models/Reservation";
import { Payment } from "../models/Payment";
import { gmailSchema, phoneSchema, emailSchema } from "../utils/contact";
import { decryptText } from "../utils/cryptoDocs";
import { notify } from "../services/notify";
import { getPlatformSettings } from "../services/platformSettings";
import { requireObjectId } from "../utils/params";
import { runWithTransaction } from "../utils/dbTransaction";
import { clearVerificationFiles, purgeVerificationFiles } from "../utils/verificationDocs";

type OwnerDecision = "approve" | "revision" | "reject";
type UserAction = "deactivate" | "reactivate" | "archive" | "restore";
type AuditTarget = "owner" | "listing" | "user";

type OwnerState =
  | "awaiting_review"
  | "revision_requested"
  | "not_submitted"
  | "approved"
  | "rejected"
  | "suspended"
  | "archived";

/* ---------- OWNER VERIFICATION RULES ---------- */

// Decisions that must carry a recorded reason (FR-A02)
const NOTE_REQUIRED: OwnerDecision[] = ["revision", "reject"];

// Which account statuses each decision may start from
const ALLOWED_FROM: Record<OwnerDecision, string[]> = {
  approve: ["pending", "rejected"],
  revision: ["pending"],
  reject: ["pending"],
};

const AUDIT_LABELS: Record<OwnerDecision, string> = {
  approve: "Approved owner",
  revision: "Requested revision from owner",
  reject: "Rejected owner",
};

/* ---------- USER ACCOUNT RULES ---------- */

const USER_ACTION_NOTE_REQUIRED: UserAction[] = ["deactivate", "archive"];

const USER_ACTION_ALLOWED_FROM: Record<UserAction, string[]> = {
  deactivate: ["active", "pending", "rejected"],
  reactivate: ["suspended"],
  archive: ["active", "pending", "rejected", "suspended"],
  restore: ["archived"],
};

const USER_ACTION_LABELS: Record<UserAction, string> = {
  deactivate: "Deactivated user",
  reactivate: "Reactivated user",
  archive: "Archived user",
  restore: "Restored user",
};

const createUserSchema = z
  .object({
    firstName: z.string().trim().min(1, "First name is required.").max(60, "First name is too long."),
    lastName: z.string().trim().min(1, "Last name is required.").max(60, "Last name is too long."),
    email: emailSchema,
    phone: phoneSchema,
    role: z.enum(["tenant", "owner", "admin"], { message: "Choose a role." }),
    password: z
      .string()
      .min(8, "Password must be at least 8 characters.")
      .max(72, "Password can be at most 72 characters."),
    adminPassword: z.string().min(1, "Confirm with your own password."),
  })
  .superRefine((value, ctx) => {
    if ((value.role === "tenant" || value.role === "owner") && !gmailSchema.safeParse(value.email).success) {
      ctx.addIssue({
        code: "custom",
        path: ["email"],
        message: "Owners and tenants must use a Gmail address (name@gmail.com).",
      });
    }
  });

const updateUserSchema = z.object({
  firstName: z.string().trim().min(1, "First name is required.").max(60, "First name is too long."),
  lastName: z.string().trim().min(1, "Last name is required.").max(60, "Last name is too long."),
  email: emailSchema,
  phone: phoneSchema,
  role: z.enum(["tenant", "owner", "admin"]).optional(),
  statusAction: z.enum(["deactivate", "reactivate", "archive", "restore"]).optional(),
  statusNote: z.string().trim().max(500, "Reason is too long.").optional(),
  newPassword: z.string().min(8, "Password must be at least 8 characters.").max(72, "Password can be at most 72 characters.").optional(),
  requirePasswordChange: z.boolean().optional(),
  actorPassword: z.string().max(72).optional(),
});

const resetPasswordSchema = z.object({
  newPassword: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(72, "Password can be at most 72 characters."),
  adminPassword: z.string().min(1, "Confirm with your own password."),
});

/* ---------- HELPERS ---------- */

function hasBothDocs(verification?: IVerification | null) {
  if (!verification) return false;
  const idReady = Boolean(verification.idDocumentKey || verification.idDocumentUrl);
  const authorityReady = Boolean(verification.authorityDocumentKey || verification.authorityDocumentUrl);
  return idReady && authorityReady;
}

function isPrivilegedRole(role: string) {
  return role === "admin" || role === "superadmin";
}

function actorIsSuperadmin(req: Request) {
  return req.auth?.role === "superadmin";
}

function ownerState(owner: {
  status: string;
  verification?: IVerification | null;
}): OwnerState {
  if (owner.status === "archived") return "archived";
  if (owner.status === "active") return "approved";
  if (owner.status === "suspended") return "suspended";
  if (owner.status === "rejected") return "rejected";
  if (owner.verification?.revisionRequested) return "revision_requested";
  if (hasBothDocs(owner.verification)) return "awaiting_review";
  return "not_submitted";
}

function firstIssue(error: { issues: { message: string }[] }) {
  return error.issues[0]?.message ?? "Invalid input.";
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function userLabel(user: { firstName: string; lastName: string; email: string; defaultRole: string }) {
  return `${user.firstName} ${user.lastName} (${user.email}) — ${user.defaultRole}`;
}

// Where an account goes back to if we have no record of its earlier status.
// Owners fall back to "pending" so they're re-reviewed, never auto-verified.
function fallbackStatus(role: UserRole): UserStatus {
  return role === "owner" ? "pending" : "active";
}

async function confirmAdminPassword(req: Request, adminPassword: string) {
  const actor = await User.findById(req.auth?.userId).select("+passwordHash");

  if (!actor) return false;

  return bcrypt.compare(adminPassword, actor.passwordHash);
}

async function blockAccountChange(
  req: Request,
  target: { _id: mongoose.Types.ObjectId; firstName: string; lastName: string; email: string; defaultRole: string },
  reason: string
) {
  await recordAudit(req, "Blocked account change", "user", target._id, userLabel(target), reason);
}

async function guardAccountChange(
  req: Request,
  target: {
    _id: mongoose.Types.ObjectId;
    firstName: string;
    lastName: string;
    email: string;
    defaultRole: string;
    status: string;
  },
  change: "deactivate" | "archive" | "reactivate" | "restore" | "role" | "edit" | "password",
  nextRole?: string
): Promise<string | null> {
  const self = String(target._id) === req.auth?.userId;
  const superadmin = actorIsSuperadmin(req);

  if ((change === "deactivate" || change === "archive") && self) {
    const reason = "You can't deactivate or archive your own account.";
    await blockAccountChange(req, target, reason);
    return reason;
  }

  if (!superadmin && change === "role" && self) {
    const reason = "You can't change your own role.";
    await blockAccountChange(req, target, reason);
    return reason;
  }

  if (!superadmin && isPrivilegedRole(target.defaultRole)) {
    const allowedSelfEdit = self && (change === "edit" || change === "password");
    if (!allowedSelfEdit) {
      const reason = "Only a superadmin can manage an administrator account.";
      await blockAccountChange(req, target, reason);
      return reason;
    }
  }

  if (!superadmin && change === "role" && nextRole && isPrivilegedRole(nextRole)) {
    const reason = "Only a superadmin can assign an administrator role.";
    await blockAccountChange(req, target, reason);
    return reason;
  }

  const removesLastSuperadmin =
    target.defaultRole === "superadmin" &&
    target.status === "active" &&
    (change === "deactivate" || change === "archive" || (change === "role" && nextRole !== "superadmin"));

  if (removesLastSuperadmin) {
    const others = await User.countDocuments({
      defaultRole: "superadmin",
      status: "active",
      _id: { $ne: target._id },
    });
    if (others === 0) {
      const reason = "The root Super Admin account cannot be deactivated or archived through user management.";
      await blockAccountChange(req, target, reason);
      return reason;
    }
  }

  return null;
}

async function recordAudit(
  req: Request,
  action: string,
  targetType: AuditTarget,
  targetId: mongoose.Types.ObjectId | string,
  targetLabel: string,
  note?: string,
  session?: mongoose.ClientSession
) {
  const actor = await User.findById(req.auth?.userId);

  await AuditLog.create(
    [{
      actorId: req.auth?.userId,
      actorName: actor ? `${actor.firstName} ${actor.lastName}` : "Administrator",
      action,
      targetType,
      targetId,
      targetLabel,
      note: note || undefined,
    }],
    session ? { session } : undefined
  );
}

/* ---------- STATS ---------- */

export async function getStats(_req: Request, res: Response) {
  try {
    const owners = await User.find({ defaultRole: "owner" })
      .select("status verification")
      .lean();

    const ownerCounts: Record<OwnerState, number> = {
      awaiting_review: 0,
      revision_requested: 0,
      not_submitted: 0,
      approved: 0,
      rejected: 0,
      suspended: 0,
      archived: 0,
    };

    owners.forEach((owner) => {
      ownerCounts[ownerState(owner)] += 1;
    });

    const [tenants, admins, totalListings, verifiedListings] = await Promise.all([
      User.countDocuments({ defaultRole: "tenant", status: { $ne: "archived" } }),
      User.countDocuments({ defaultRole: { $in: ["admin", "superadmin"] }, status: { $ne: "archived" } }),
      Listing.countDocuments(),
      Listing.countDocuments({ verified: true }),
    ]);

    res.json({
      users: {
        tenants,
        owners: owners.filter((owner) => owner.status !== "archived").length,
        admins,
      },
      owners: ownerCounts,
      listings: {
        total: totalListings,
        verified: verifiedListings,
        unverified: totalListings - verifiedListings,
      },
    });
  } catch (error) {
    console.error("Failed to fetch stats:", error);
    res.status(500).json({ message: "Failed to fetch stats." });
  }
}

/* ---------- OWNER VERIFICATION ---------- */

export async function getOwners(_req: Request, res: Response) {
  try {
    const owners = await User.find({ defaultRole: "owner" })
      .select("firstName lastName email status verification createdAt")
      .sort({ createdAt: -1 })
      .lean();

    res.json({
      owners: owners.map((owner) => ({
        ...owner,
        state: ownerState(owner),
        verification: owner.verification
          ? {
              submittedAt: owner.verification.submittedAt,
              reviewedAt: owner.verification.reviewedAt,
              reviewNote: owner.verification.reviewNote,
              revisionRequested: owner.verification.revisionRequested,
              hasIdDocument: Boolean(owner.verification.idDocumentKey || owner.verification.idDocumentUrl),
              hasAuthorityDocument: Boolean(owner.verification.authorityDocumentKey || owner.verification.authorityDocumentUrl),
              idDocumentUrl: owner.verification.idDocumentKey ? undefined : decryptText(owner.verification.idDocumentUrl),
              authorityDocumentUrl: owner.verification.authorityDocumentKey ? undefined : decryptText(owner.verification.authorityDocumentUrl),
            }
          : undefined,
      })),
    });
  } catch (error) {
    console.error("Failed to fetch owners:", error);
    res.status(500).json({ message: "Failed to fetch owners." });
  }
}

export async function reviewOwner(req: Request, res: Response) {
  try {
    const id = requireObjectId(req, res, "id");
    if (!id) return;

    const { decision, note } = req.body as { decision?: OwnerDecision; note?: string };

    if (!decision || !Object.keys(ALLOWED_FROM).includes(decision)) {
      return res.status(400).json({ message: "Invalid decision." });
    }

    const trimmedNote = typeof note === "string" ? note.trim().slice(0, 500) : "";

    if (NOTE_REQUIRED.includes(decision) && !trimmedNote) {
      return res.status(400).json({ message: "A reason is required for this decision." });
    }

    const owner = await User.findOne({ _id: id, defaultRole: "owner" });

    if (!owner) {
      return res.status(404).json({ message: "Owner not found." });
    }

    if (!ALLOWED_FROM[decision].includes(owner.status)) {
      return res
        .status(400)
        .json({ message: `Can't apply "${decision}" to an owner whose status is ${owner.status}.` });
    }

    if (!hasBothDocs(owner.verification)) {
      return res
        .status(400)
        .json({ message: "This owner hasn't submitted both documents yet." });
    }

    if (decision === "approve") {
      try {
        await purgeVerificationFiles(owner.verification);
      } catch (error) {
        console.error("Failed to delete verification files:", error);
        return res.status(500).json({ message: "The documents could not be deleted, so the owner was not approved." });
      }
      if (owner.verification) clearVerificationFiles(owner.verification);
      owner.status = "active";
    } else if (decision === "reject") {
      owner.status = "rejected";
    }

    if (owner.verification) {
      owner.verification.reviewedAt = new Date();
      owner.verification.reviewNote = trimmedNote || undefined;
      owner.verification.revisionRequested = decision === "revision";
    }

    await runWithTransaction(async (session) => {
      await owner.save(session ? { session } : undefined);
      if (decision === "approve") {
        await notify(owner._id, "owner_verified", "Account verified", "An administrator verified your owner account.", session);
      }
      await recordAudit(
        req,
        AUDIT_LABELS[decision],
        "owner",
        owner._id,
        `${owner.firstName} ${owner.lastName} (${owner.email})`,
        trimmedNote,
        session
      );
    });

    res.json({ message: "Decision saved.", status: owner.status });
  } catch (error) {
    console.error("Failed to review owner:", error);
    res.status(500).json({ message: "Failed to save decision." });
  }
}

/* ---------- LISTING APPROVALS ---------- */

export async function getAdminListings(_req: Request, res: Response) {
  try {
    const listings = await Listing.find({ archivedAt: null }).sort({ createdAt: -1 }).limit(300).lean();
    res.json({ listings });
  } catch (error) {
    console.error("Failed to fetch listings:", error);
    res.status(500).json({ message: "Failed to fetch listings." });
  }
}

export async function reviewListing(req: Request, res: Response) {
  try {
    const id = requireObjectId(req, res, "id");
    if (!id) return;

    const { decision, note } = req.body as { decision?: "approve" | "revoke" | "disapprove"; note?: string };

    if (decision !== "approve" && decision !== "revoke" && decision !== "disapprove") {
      return res.status(400).json({ message: "Invalid decision." });
    }

    const trimmedNote = typeof note === "string" ? note.trim().slice(0, 500) : "";
    const removing = decision === "revoke" || decision === "disapprove";

    if (removing && !trimmedNote) {
      return res.status(400).json({ message: "A comment is required when a listing is disapproved." });
    }

    const listing = await Listing.findOne({ _id: id, archivedAt: null });

    if (!listing) {
      return res.status(404).json({ message: "Listing not found." });
    }

    listing.reviewNote = trimmedNote || undefined;
    listing.reviewedAt = new Date();

    if (decision === "approve") {
      listing.reviewNote = undefined;
      // Listings created by an owner can only be approved after that owner is verified
      if (listing.ownerId) {
        const owner = await User.findById(listing.ownerId).select("status");

        if (!owner || owner.status !== "active") {
          return res.status(400).json({
            message: "Verify the owner's documents before approving their listings.",
          });
        }
      }

      listing.verified = true;
    } else {
      listing.verified = false;
    }

    const auditAction = decision === "approve"
      ? "Approved listing"
      : decision === "disapprove"
        ? "Disapproved listing"
        : "Revoked listing approval";

    await runWithTransaction(async (session) => {
      await listing.save(session ? { session } : undefined);
      if (listing.ownerId) {
        await notify(
          listing.ownerId,
          decision === "approve" ? "listing_approved" : "listing_disapproved",
          decision === "approve" ? "Listing approved" : "Listing disapproved",
          decision === "approve"
            ? `${listing.title} is approved.`
            : `${listing.title} was disapproved. ${trimmedNote}`,
          session
        );
      }
      await recordAudit(
        req,
        auditAction,
        "listing",
        listing._id,
        `${listing.title} (${listing.barangay})`,
        trimmedNote,
        session
      );
    });

    res.json({ message: "Decision saved.", verified: listing.verified });
  } catch (error) {
    console.error("Failed to review listing:", error);
    res.status(500).json({ message: "Failed to save decision." });
  }
}

/* ---------- USER MANAGEMENT ---------- */

export async function getUsers(req: Request, res: Response) {
  try {
    const query = req.auth?.role === "superadmin" ? User.find() : User.find({ defaultRole: { $in: ["tenant", "owner"] } });
    const users = await query
      .select("firstName lastName email phone defaultRole status createdAt archivedAt lastLoginAt mustChangePassword")
      .sort({ createdAt: -1 })
      .limit(500)
      .lean();

    res.json({ users });
  } catch (error) {
    console.error("Failed to fetch users:", error);
    res.status(500).json({ message: "Failed to fetch users." });
  }
}

export async function createUser(req: Request, res: Response) {
  try {
    const parsed = createUserSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ message: firstIssue(parsed.error) });
    }

    const { firstName, lastName, email, phone, role, password, adminPassword } = parsed.data;

    if (isPrivilegedRole(role) && !actorIsSuperadmin(req)) {
      const actor = await User.findById(req.auth?.userId);
      if (actor) {
        await recordAudit(
          req,
          "Blocked account change",
          "user",
          actor._id,
          userLabel(actor),
          "Only a superadmin can create an administrator account."
        );
      }
      return res.status(403).json({ message: "Only a superadmin can create an administrator account." });
    }

    if (!(await confirmAdminPassword(req, adminPassword))) {
      return res.status(403).json({ message: "Your password is incorrect." });
    }

    const existing = await User.findOne({ email });

    if (existing) {
      return res.status(409).json({ message: "An account with this email already exists." });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const created = await User.create({
      firstName,
      lastName,
      email,
      phone,
      passwordHash,
      defaultRole: role,
      emailVerified: true,
      // New owners still have to submit documents and be verified
      status: role === "owner" ? "pending" : "active",
    });

    await recordAudit(req, "Created user account", "user", created._id, userLabel(created));

    res.status(201).json({ message: "User created." });
  } catch (error: any) {
    if (error?.code === 11000) {
      return res.status(409).json({ message: "An account with this email already exists." });
    }
    console.error("Failed to create user:", error);
    res.status(500).json({ message: "Failed to create user." });
  }
}

export async function updateUser(req: Request, res: Response) {
  try {
    const id = requireObjectId(req, res, "id");
    if (!id) return;
    const parsed = updateUserSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: firstIssue(parsed.error) });

    const input = parsed.data;
    const target = await User.findById(id);
    if (!target) return res.status(404).json({ message: "User not found." });

    const nextRole = input.role ?? target.defaultRole;
    if (nextRole === "superadmin") return res.status(403).json({ message: "The root Super Admin role cannot be assigned through user management." });
    if ((nextRole === "tenant" || nextRole === "owner") && !gmailSchema.safeParse(input.email).success) {
      return res.status(400).json({ message: "Owners and tenants must use a Gmail address (name@gmail.com)." });
    }

    const roleChanged = Boolean(input.role && input.role !== target.defaultRole);
    const statusAction = input.statusAction;
    if (target.status === "archived" && statusAction !== "restore") {
      return res.status(400).json({ message: "Restore this account before editing it." });
    }
    if (statusAction) {
      if (!USER_ACTION_ALLOWED_FROM[statusAction].includes(target.status)) {
        return res.status(400).json({ message: `Can't ${statusAction} an account whose status is ${target.status}.` });
      }
      const statusBlocked = await guardAccountChange(req, target, statusAction);
      if (statusBlocked) return res.status(403).json({ message: statusBlocked });
      if (USER_ACTION_NOTE_REQUIRED.includes(statusAction) && !input.statusNote?.trim()) {
        return res.status(400).json({ message: "A reason is required for this action." });
      }
    }
    if (roleChanged) {
      const roleBlocked = await guardAccountChange(req, target, "role", nextRole);
      if (roleBlocked) return res.status(403).json({ message: roleBlocked });
    }

    const settings = await getPlatformSettings();
    const isStaff = nextRole === "admin";
    const minPasswordLength = isStaff ? settings.security.adminMinPasswordLength : settings.security.minPasswordLength;
    if (input.newPassword && input.newPassword.length < minPasswordLength) {
      return res.status(400).json({ message: `Use at least ${minPasswordLength} characters for the new password.` });
    }
    const needsActorPassword = Boolean(input.newPassword || roleChanged || target.defaultRole === "admin");
    if (needsActorPassword) {
      if (!input.actorPassword) return res.status(400).json({ message: "Confirm this change with your own password." });
      const actor = await User.findById(req.auth?.userId).select("+passwordHash");
      if (!actor || !(await bcrypt.compare(input.actorPassword, actor.passwordHash))) {
        return res.status(401).json({ message: "Your password is incorrect." });
      }
    }

    if (input.email !== target.email) {
      const taken = await User.findOne({ email: input.email, _id: { $ne: target._id } });
      if (taken) return res.status(409).json({ message: "Another account already uses this email." });
    }

    const changes: string[] = [];
    if (input.firstName !== target.firstName || input.lastName !== target.lastName) changes.push(`Name: ${target.firstName} ${target.lastName} → ${input.firstName} ${input.lastName}`);
    if (input.email !== target.email) changes.push(`Email: ${target.email} → ${input.email}`);
    if (input.phone !== target.phone) changes.push("Contact number updated");
    if (roleChanged) changes.push(`Role: ${target.defaultRole} → ${nextRole}`);
    if (input.newPassword) changes.push("Password reset by administrator");
    if (input.requirePasswordChange && !target.mustChangePassword) changes.push("Required password change enabled");

    target.firstName = input.firstName;
    target.lastName = input.lastName;
    target.email = input.email;
    target.phone = input.phone;
    if (roleChanged) target.defaultRole = nextRole as UserRole;
    if (input.newPassword) {
      target.passwordHash = await bcrypt.hash(input.newPassword, 12);
      target.passwordChangedAt = new Date();
      target.mustChangePassword = true;
    } else if (input.requirePasswordChange) {
      target.mustChangePassword = true;
    }

    if (statusAction === "deactivate") {
      target.statusBeforeDeactivation = target.status;
      target.status = "suspended";
      changes.push("Account deactivated");
    } else if (statusAction === "reactivate") {
      target.status = target.statusBeforeDeactivation ?? fallbackStatus(target.defaultRole);
      target.statusBeforeDeactivation = undefined;
      changes.push("Account reactivated");
    } else if (statusAction === "archive") {
      target.statusBeforeArchive = target.status;
      target.status = "archived";
      target.archivedAt = new Date();
      changes.push("Account archived");
    } else if (statusAction === "restore") {
      target.status = target.statusBeforeArchive ?? fallbackStatus(target.defaultRole);
      target.statusBeforeArchive = undefined;
      target.archivedAt = undefined;
      changes.push("Account restored");
    }

    if (changes.length === 0) return res.json({ message: "Nothing to change." });
    await target.save();
    await recordAudit(req, "Updated user account", "user", target._id, userLabel(target), [changes.join("; "), input.statusNote?.trim()].filter(Boolean).join(" · "));
    res.json({ message: "Account changes saved.", status: target.status });
  } catch (error: any) {
    if (error?.code === 11000) return res.status(409).json({ message: "Another account already uses this email." });
    console.error("Failed to update user:", error);
    res.status(500).json({ message: "Failed to update user." });
  }
}

export async function setUserStatus(req: Request, res: Response) {
  try {
    const id = requireObjectId(req, res, "id");
    if (!id) return;

    const { action, note } = req.body as { action?: UserAction; note?: string };

    if (!action || !Object.keys(USER_ACTION_ALLOWED_FROM).includes(action)) {
      return res.status(400).json({ message: "Invalid action." });
    }

    const trimmedNote = typeof note === "string" ? note.trim().slice(0, 500) : "";

    if (USER_ACTION_NOTE_REQUIRED.includes(action) && !trimmedNote) {
      return res.status(400).json({ message: "A reason is required for this action." });
    }

    const target = await User.findById(id);

    if (!target) {
      return res.status(404).json({ message: "User not found." });
    }

    if (!USER_ACTION_ALLOWED_FROM[action].includes(target.status)) {
      return res
        .status(400)
        .json({ message: `Can't ${action} an account whose status is ${target.status}.` });
    }

    const blocked = await guardAccountChange(req, target, action);
    if (blocked) {
      return res.status(403).json({ message: blocked });
    }

    if (action === "deactivate") {
      target.statusBeforeDeactivation = target.status;
      target.status = "suspended";
    } else if (action === "reactivate") {
      target.status = target.statusBeforeDeactivation ?? fallbackStatus(target.defaultRole);
      target.statusBeforeDeactivation = undefined;
    } else if (action === "archive") {
      target.statusBeforeArchive = target.status;
      target.status = "archived";
      target.archivedAt = new Date();
    } else {
      target.status = target.statusBeforeArchive ?? fallbackStatus(target.defaultRole);
      target.statusBeforeArchive = undefined;
      target.archivedAt = undefined;
    }

    await target.save();

    await recordAudit(req, USER_ACTION_LABELS[action], "user", target._id, userLabel(target), trimmedNote);

    res.json({ message: "Account updated.", status: target.status });
  } catch (error) {
    console.error("Failed to change user status:", error);
    res.status(500).json({ message: "Failed to update this account." });
  }
}

export async function resetUserPassword(req: Request, res: Response) {
  try {
    const id = requireObjectId(req, res, "id");
    if (!id) return;

    const parsed = resetPasswordSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ message: firstIssue(parsed.error) });
    }

    const { newPassword, adminPassword } = parsed.data;

    if (!(await confirmAdminPassword(req, adminPassword))) {
      return res.status(403).json({ message: "Your password is incorrect." });
    }

    const target = await User.findById(id);

    if (!target) {
      return res.status(404).json({ message: "User not found." });
    }

    if (target.status === "archived") {
      return res.status(400).json({ message: "Restore this account before resetting its password." });
    }

    const blocked = await guardAccountChange(req, target, "password");
    if (blocked) {
      return res.status(403).json({ message: blocked });
    }

    target.passwordHash = await bcrypt.hash(newPassword, 12);
    await target.save();

    // The password itself is never written to the log
    await recordAudit(req, "Reset user password", "user", target._id, userLabel(target));

    res.json({ message: "Password updated." });
  } catch (error) {
    console.error("Failed to reset password:", error);
    res.status(500).json({ message: "Failed to reset password." });
  }
}

/* ---------- REPORTS ---------- */

export async function getReports(_req: Request, res: Response) {
  try {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const [listingsByType, listingsByBarangay, priceStats, availability, usersByRole, staleListings, reservations, payments] =
      await Promise.all([
        Listing.aggregate([
          { $group: { _id: "$type", count: { $sum: 1 }, avgPrice: { $avg: "$price" } } },
          { $sort: { count: -1 } },
        ]),
        Listing.aggregate([
          { $group: { _id: "$barangay", count: { $sum: 1 } } },
          { $sort: { count: -1 } },
          { $limit: 8 },
        ]),
        Listing.aggregate([
          {
            $group: {
              _id: null,
              avg: { $avg: "$price" },
              min: { $min: "$price" },
              max: { $max: "$price" },
              avgTransparency: { $avg: "$transparency" },
            },
          },
        ]),
        Listing.aggregate([{ $group: { _id: "$available", count: { $sum: 1 } } }]),
        User.aggregate([
          { $match: { status: { $ne: "archived" } } },
          { $group: { _id: "$defaultRole", count: { $sum: 1 } } },
        ]),
        Listing.countDocuments({ updatedAt: { $lt: thirtyDaysAgo } }),
        Reservation.aggregate([{ $group: { _id: "$queueStatus", count: { $sum: 1 } } }]),
        Payment.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
      ]);

    res.json({
      listingsByType,
      listingsByBarangay,
      priceStats: priceStats[0] ?? null,
      availability,
      usersByRole,
      staleListings,
      reservations,
      payments,
    });
  } catch (error) {
    console.error("Failed to build reports:", error);
    res.status(500).json({ message: "Failed to build reports." });
  }
}

/* ---------- ACTIVITY LOG (filterable) ---------- */


/** Admins can review only the audit entries generated by their own account. */
export async function getOwnAuditLog(req: Request, res: Response) {
  try {
    const actorId = req.auth?.userId;
    if (!actorId) return res.status(401).json({ message: "Authentication required." });
    const { search = "", targetType = "", from = "", to = "" } = req.query as Record<string, string>;
    const query: Record<string, unknown> = { actorId: new mongoose.Types.ObjectId(actorId) };
    if (["owner", "listing", "user"].includes(targetType)) query.targetType = targetType;
    if (from || to) {
      const createdAt: Record<string, Date> = {};
      if (from && !Number.isNaN(Date.parse(from))) createdAt.$gte = new Date(`${from}T00:00:00.000Z`);
      if (to && !Number.isNaN(Date.parse(to))) createdAt.$lte = new Date(`${to}T23:59:59.999Z`);
      if (Object.keys(createdAt).length) query.createdAt = createdAt;
    }
    if (search.trim()) {
      const escaped = search.trim().slice(0, 120).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      query.$or = ["action", "targetLabel", "note"].map((field) => ({ [field]: { $regex: escaped, $options: "i" } }));
    }
    const entries = await AuditLog.find(query).sort({ createdAt: -1 }).limit(300).lean();
    res.json({ entries, total: entries.length });
  } catch (error) {
    console.error("Failed to fetch own audit log:", error);
    res.status(500).json({ message: "Failed to fetch audit log." });
  }
}

export async function getAuditLog(req: Request, res: Response) {
  try {
    const search = asString(req.query.search)?.slice(0, 100);
    const action = asString(req.query.action);
    const targetType = asString(req.query.targetType);
    const actor = asString(req.query.actor);
    const from = asString(req.query.from);
    const to = asString(req.query.to);

    const filter: Record<string, unknown> = {};

    if (action) filter.action = action;
    if (actor) filter.actorName = actor;
    if (targetType && ["owner", "listing", "user"].includes(targetType)) {
      filter.targetType = targetType;
    }

    const range: Record<string, Date> = {};

    if (from) {
      const start = new Date(`${from}T00:00:00`);
      if (!isNaN(start.getTime())) range.$gte = start;
    }
    if (to) {
      const end = new Date(`${to}T23:59:59.999`);
      if (!isNaN(end.getTime())) range.$lte = end;
    }
    if (Object.keys(range).length > 0) filter.createdAt = range;

    if (search) {
      const pattern = new RegExp(escapeRegex(search), "i");
      filter.$or = [
        { targetLabel: pattern },
        { note: pattern },
        { action: pattern },
        { actorName: pattern },
      ];
    }

    const [entries, total, actions, actors] = await Promise.all([
      AuditLog.find(filter).sort({ createdAt: -1 }).limit(300).lean(),
      AuditLog.countDocuments(filter),
      AuditLog.distinct("action"),
      AuditLog.distinct("actorName"),
    ]);

    res.json({ entries, total, actions: actions.sort(), actors: actors.sort() });
  } catch (error) {
    console.error("Failed to fetch audit log:", error);
    res.status(500).json({ message: "Failed to fetch audit log." });
  }
}

export async function getPayments(req: Request, res: Response) {
  try {
    const status = asString(req.query.status);
    const filter: Record<string, unknown> = {};
    if (status && ["pending", "paid", "cancelled", "needs_refund", "refunded"].includes(status)) {
      filter.status = status;
    }
    const payments = await Payment.find(filter)
      .sort({ createdAt: -1 })
      .limit(200)
      .populate("tenantId", "firstName lastName email")
      .populate("listingId", "title barangay")
      .lean();
    res.json({ payments });
  } catch (error) {
    console.error("Failed to fetch payments:", error);
    res.status(500).json({ message: "Failed to fetch payments." });
  }
}

export async function markPaymentRefunded(req: Request, res: Response) {
  try {
    const id = requireObjectId(req, res, "id");
    if (!id) return;
    const payment = await Payment.findById(id);
    if (!payment) return res.status(404).json({ message: "Payment not found." });
    if (payment.status !== "needs_refund") {
      return res.status(400).json({ message: "Only a payment that needs a refund can be marked refunded." });
    }
    payment.status = "refunded";
    payment.note = "Marked refunded by an administrator.";
    await payment.save();
    await recordAudit(req, "Marked payment refunded", "listing", payment.listingId, `Payment ${payment._id}`, payment.note);
    res.json({ message: "Payment marked refunded.", status: payment.status });
  } catch (error) {
    console.error("Failed to mark refund:", error);
    res.status(500).json({ message: "Failed to update the payment." });
  }
}