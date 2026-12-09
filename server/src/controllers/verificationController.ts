import { Request, Response } from "express";
import { User } from "../models/User";
import type { IUser, IVerification, UserStatus } from "../models/User";
import { decryptText } from "../utils/cryptoDocs";
import { readEncryptedDoc, saveEncryptedDoc, sniffFile, uploadLimitMB } from "../utils/files";
import { routeParam, requireObjectId } from "../utils/params";
import { purgeVerificationFiles, verificationDocsReadable } from "../utils/verificationDocs";
import { getPlatformSettings, type DocumentVerificationSettings } from "../services/platformSettings";
import { recordAudit } from "../services/audit";

type DocKind = "id" | "authority";

const DOC_LABELS: Record<DocKind, string> = { id: "Government ID", authority: "Proof of authority" };

/* ---------- Shared helpers (also used by adminController) ---------- */

function hasIdDocument(verification?: IVerification | null) {
  return Boolean(verification?.idDocumentKey || verification?.idDocumentUrl);
}

function hasAuthorityDocument(verification?: IVerification | null) {
  return Boolean(verification?.authorityDocumentKey || verification?.authorityDocumentUrl);
}

/**
 * True when the owner uploaded every document the platform currently requires
 * (settings.documentVerification) and at least one document overall.
 */
export function hasRequiredDocuments(
  verification: IVerification | null | undefined,
  rules: Pick<DocumentVerificationSettings, "requireGovernmentId" | "requireProofOfAuthority">
) {
  if (!verification) return false;
  const id = hasIdDocument(verification);
  const authority = hasAuthorityDocument(verification);
  if (rules.requireGovernmentId && !id) return false;
  if (rules.requireProofOfAuthority && !authority) return false;
  return id || authority;
}

/** Rejected owners may upload new documents only while the platform allows resubmission. */
export function canResubmitDocuments(status: UserStatus, rules: Pick<DocumentVerificationSettings, "allowResubmissionAfterRejection">) {
  return status === "rejected" && rules.allowResubmissionAfterRejection;
}

/** The documents were deleted after approval (teammate purge) — nobody can open them any more. */
export function documentsPurged(status: UserStatus, verification?: IVerification | null) {
  if (verification?.documentsPurgedAt) return true;
  return status === "active" && !verificationDocsReadable(verification);
}

function presentVerification(status: UserStatus, verification?: IVerification | null) {
  if (!verification) return null;
  const purged = documentsPurged(status, verification);
  return {
    submittedAt: verification.submittedAt,
    reviewedAt: verification.reviewedAt,
    reviewNote: verification.reviewNote,
    revisionRequested: verification.revisionRequested,
    approvedAt: verification.approvedAt,
    rejectedAt: verification.rejectedAt,
    documentsPurgedAt: verification.documentsPurgedAt,
    documentsPurged: purged,
    hasIdDocument: !purged && hasIdDocument(verification),
    hasAuthorityDocument: !purged && hasAuthorityDocument(verification),
    idDocumentUrl: purged || verification.idDocumentKey ? undefined : decryptText(verification.idDocumentUrl),
    authorityDocumentUrl:
      purged || verification.authorityDocumentKey ? undefined : decryptText(verification.authorityDocumentUrl),
  };
}

/**
 * The owner's own verification summary (GET /verification/me, POST /verification):
 * `{ status, verification, approvedAt, documentsPurgedAt, canResubmit, requirements }`.
 */
export async function verificationSummary(user: Pick<IUser, "status" | "verification">) {
  const settings = await getPlatformSettings();
  const rules = settings.documentVerification;
  let maxFileMB: number;
  try {
    maxFileMB = await uploadLimitMB("document");
  } catch {
    maxFileMB = settings.uploads.documentMaxMB;
  }
  return {
    status: user.status,
    verification: presentVerification(user.status, user.verification),
    approvedAt: user.verification?.approvedAt ?? null,
    documentsPurgedAt: user.verification?.documentsPurgedAt ?? null,
    canResubmit: canResubmitDocuments(user.status, rules),
    requirements: {
      requireGovernmentId: rules.requireGovernmentId,
      requireProofOfAuthority: rules.requireProofOfAuthority,
      acceptPdf: rules.acceptPdf,
      allowResubmissionAfterRejection: rules.allowResubmissionAfterRejection,
      maxFileMB,
    },
  };
}

/* ---------- Owner: own verification ---------- */

export async function getMyVerification(req: Request, res: Response) {
  try {
    const user = await User.findById(req.auth?.userId);

    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }

    res.json(await verificationSummary(user));
  } catch (error) {
    console.error("Failed to fetch verification:", error);
    res.status(500).json({ message: "Failed to fetch verification." });
  }
}

function uploadedFile(req: Request, field: string): Express.Multer.File | undefined {
  const files = req.files as Record<string, Express.Multer.File[]> | undefined;
  return files?.[field]?.[0];
}

function missingDocumentsMessage(rules: DocumentVerificationSettings) {
  if (rules.requireGovernmentId && rules.requireProofOfAuthority) {
    return "Upload both a government ID and proof of authority.";
  }
  if (rules.requireGovernmentId) return "Upload a government ID.";
  if (rules.requireProofOfAuthority) return "Upload proof of authority.";
  return "Upload at least one document.";
}

export async function submitVerification(req: Request, res: Response) {
  try {
    const settings = await getPlatformSettings();
    const rules = settings.documentVerification;
    const idFile = uploadedFile(req, "idDocument");
    const authorityFile = uploadedFile(req, "authorityDocument");

    if ((rules.requireGovernmentId && !idFile) || (rules.requireProofOfAuthority && !authorityFile) || (!idFile && !authorityFile)) {
      return res.status(400).json({ message: missingDocumentsMessage(rules), code: "DOCUMENTS_REQUIRED" });
    }

    const idMime = idFile ? sniffFile(idFile.buffer) : undefined;
    const authorityMime = authorityFile ? sniffFile(authorityFile.buffer) : undefined;
    const typeMessage = rules.acceptPdf
      ? "Documents must be JPEG, PNG, WebP, or PDF files."
      : "Documents must be JPEG, PNG, or WebP images.";
    const badType = (mime: string | null | undefined) => mime === null || (!rules.acceptPdf && mime === "application/pdf");
    if (badType(idMime) || badType(authorityMime)) {
      return res.status(400).json({ message: typeMessage, code: "INVALID_DOCUMENT_TYPE" });
    }

    const user = await User.findById(req.auth?.userId);

    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }

    if (user.status === "active") {
      return res.status(400).json({ message: "Your account is already verified." });
    }

    if (user.status === "suspended" || user.status === "archived") {
      return res.status(403).json({ message: "Your account is suspended. Please contact an administrator." });
    }

    if (user.status === "rejected" && !rules.allowResubmissionAfterRejection) {
      return res.status(403).json({
        message: "Resubmitting documents after a rejection is turned off. Please contact support.",
        code: "RESUBMISSION_DISABLED",
      });
    }

    const previous: IVerification = {
      idDocumentKey: user.verification?.idDocumentKey,
      authorityDocumentKey: user.verification?.authorityDocumentKey,
    };

    const idKey = idFile ? await saveEncryptedDoc(idFile.buffer) : undefined;
    const authorityKey = authorityFile ? await saveEncryptedDoc(authorityFile.buffer) : undefined;

    // A (re)submission always starts a fresh review: status pending, no revision flag.
    user.verification = {
      idDocumentKey: idKey,
      idDocumentMime: idKey ? idMime ?? undefined : undefined,
      authorityDocumentKey: authorityKey,
      authorityDocumentMime: authorityKey ? authorityMime ?? undefined : undefined,
      submittedAt: new Date(),
      revisionRequested: false,
    };
    user.status = "pending";

    await user.save();

    // The replaced files are no longer referenced; delete them (best effort).
    try {
      await purgeVerificationFiles(previous);
    } catch (error) {
      console.error("Failed to delete replaced verification files:", error);
    }

    res.json(await verificationSummary(user));
  } catch (error) {
    console.error("Failed to submit verification:", error);
    res.status(500).json({ message: "Failed to submit verification." });
  }
}

function isMissingFile(error: unknown) {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "ENOENT";
}

async function streamDocument(res: Response, verification: IVerification | undefined, kind: DocKind) {
  const key = kind === "id" ? verification?.idDocumentKey : verification?.authorityDocumentKey;
  const mime = kind === "id" ? verification?.idDocumentMime : verification?.authorityDocumentMime;
  if (!key || !mime) {
    res.status(404).json({ message: "That document was not uploaded." });
    return;
  }
  let bytes: Buffer;
  try {
    bytes = await readEncryptedDoc(key);
  } catch (error) {
    if (isMissingFile(error)) {
      res.status(404).json({ message: "That document is no longer available." });
      return;
    }
    throw error;
  }
  res.setHeader("Content-Type", mime);
  res.setHeader("Content-Disposition", `inline; filename="${kind}-document"`);
  res.setHeader("Cache-Control", "no-store");
  res.send(bytes);
}

function documentKind(req: Request): DocKind | null {
  const kindParam = routeParam(req.params.kind as string | string[] | undefined);
  return kindParam === "authority" ? "authority" : kindParam === "id" ? "id" : null;
}

export async function readMyDocument(req: Request, res: Response) {
  try {
    const kind = documentKind(req);
    if (!kind) return res.status(400).json({ message: "Unknown document." });
    const user = await User.findById(req.auth?.userId);
    if (!user) return res.status(404).json({ message: "User not found." });

    const key = kind === "id" ? user.verification?.idDocumentKey : user.verification?.authorityDocumentKey;
    if (!key && documentsPurged(user.status, user.verification)) {
      return res.status(410).json({
        message: "Your documents were deleted after your account was approved.",
        code: "DOCUMENTS_PURGED",
        documentsPurgedAt: user.verification?.documentsPurgedAt ?? null,
      });
    }

    await streamDocument(res, user.verification, kind);
  } catch (error) {
    console.error("Failed to read document:", error);
    if (!res.headersSent) res.status(500).json({ message: "Failed to open the document." });
  }
}

/* ---------- Admin: an owner's documents ---------- */

export async function readOwnerDocument(req: Request, res: Response) {
  try {
    const id = requireObjectId(req, res, "id");
    if (!id) return;
    const kind = documentKind(req);
    if (!kind) return res.status(400).json({ message: "Unknown document." });

    const owner = await User.findOne({ _id: id, defaultRole: "owner" });
    if (!owner) return res.status(404).json({ message: "Owner not found." });

    const targetLabel = `${owner.firstName} ${owner.lastName} (${owner.email})`;

    // Approved owners' documents are deleted on approval (teammate change): nobody may open them.
    if (owner.status === "active" || !verificationDocsReadable(owner.verification)) {
      await recordAudit({
        req,
        action: "Blocked document access",
        targetType: "owner",
        targetId: owner._id,
        targetLabel,
        note: `${DOC_LABELS[kind]}: ${
          owner.verification?.documentsPurgedAt || owner.status === "active"
            ? "the documents were deleted after approval"
            : "no document is stored"
        }`,
        severity: "warning",
      });
      return res.status(404).json({ message: "That document is no longer available." });
    }

    await recordAudit({
      req,
      action: "Viewed owner document",
      targetType: "owner",
      targetId: owner._id,
      targetLabel,
      note: DOC_LABELS[kind],
    });

    await streamDocument(res, owner.verification, kind);
  } catch (error) {
    console.error("Failed to read owner document:", error);
    if (!res.headersSent) res.status(500).json({ message: "Failed to open the document." });
  }
}
