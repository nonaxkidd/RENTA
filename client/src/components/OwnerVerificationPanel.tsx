import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import api from "../services/api";
import { getStoredUser, setStoredUser } from "../lib/auth";
import { apiErrorMessage, apiErrorStatus } from "../lib/apiError";
import { usePlatform } from "../lib/platform";
import { useI18n } from "../i18n/I18nProvider";
import "./OwnerVerificationPanel.css";

type OwnerStatus = "pending" | "active" | "suspended" | "rejected" | "archived";
type DocKind = "id" | "authority";

interface VerificationInfo {
  hasIdDocument: boolean;
  hasAuthorityDocument: boolean;
  submittedAt?: string;
  reviewedAt?: string;
  reviewNote?: string;
  revisionRequested: boolean;
  approvedAt?: string;
  rejectedAt?: string;
  documentsPurgedAt?: string;
}

interface Requirements {
  requireGovernmentId: boolean;
  requireProofOfAuthority: boolean;
  acceptPdf: boolean;
  maxMB: number;
}

interface VerificationState {
  status: OwnerStatus;
  verification: VerificationInfo | null;
  /** From the server when it says so; otherwise derived from the platform setting. */
  canResubmit?: boolean;
  requirements?: Partial<Requirements>;
}

export interface OwnerVerificationPanelProps {
  onStatusChange: () => void;
  /** Opens another dashboard view (e.g. "help"). */
  onNavigate?: (view: string) => void;
}

type Dict = Record<string, unknown>;

function asDict(value: unknown): Dict | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Dict) : null;
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

function bool(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function parseResponse(input: unknown): VerificationState | null {
  const data = asDict(input);
  if (!data) return null;
  const rawStatus = data.status;
  const status: OwnerStatus =
    rawStatus === "active" || rawStatus === "suspended" || rawStatus === "rejected" || rawStatus === "archived"
      ? rawStatus
      : "pending";
  const v = asDict(data.verification);
  const verification: VerificationInfo | null = v
    ? {
        hasIdDocument: v.hasIdDocument === true,
        hasAuthorityDocument: v.hasAuthorityDocument === true,
        submittedAt: str(v.submittedAt),
        reviewedAt: str(v.reviewedAt),
        reviewNote: str(v.reviewNote),
        revisionRequested: v.revisionRequested === true,
        approvedAt: str(v.approvedAt) ?? str(data.approvedAt),
        rejectedAt: str(v.rejectedAt) ?? str(data.rejectedAt),
        documentsPurgedAt: str(v.documentsPurgedAt) ?? str(data.documentsPurgedAt),
      }
    : null;
  const req = asDict(data.requirements);
  const requirements: Partial<Requirements> | undefined = req
    ? {
        requireGovernmentId: bool(req.requireGovernmentId),
        requireProofOfAuthority: bool(req.requireProofOfAuthority),
        acceptPdf: bool(req.acceptPdf),
        maxMB:
          typeof req.documentMaxMB === "number" ? req.documentMaxMB : typeof req.maxMB === "number" ? req.maxMB : undefined,
      }
    : undefined;
  return { status, verification, canResubmit: bool(data.canResubmit), requirements };
}

// Keeps the cached login info in sync when an admin has changed the status
function syncStoredStatus(status: string): boolean {
  const stored = getStoredUser();
  if (!stored || stored.status === status) return false;

  setStoredUser({ ...stored, status });
  return true;
}

function OwnerVerificationPanel({ onStatusChange, onNavigate }: OwnerVerificationPanelProps) {
  const { t, formatDate } = useI18n();
  const { settings } = usePlatform();
  const [data, setData] = useState<VerificationState | null>(null);
  const [loadError, setLoadError] = useState("");
  const [idFile, setIdFile] = useState<File | null>(null);
  const [authorityFile, setAuthorityFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formMessage, setFormMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [fileMessage, setFileMessage] = useState("");
  const [filesGone, setFilesGone] = useState(false);
  const [replacing, setReplacing] = useState(false);

  const fetchVerification = useCallback(
    () => api.get<unknown>("/verification/me").then((response) => parseResponse(response.data)),
    [],
  );

  const apply = useCallback(
    (next: VerificationState | null) => {
      if (!next) return;
      setData(next);
      setLoadError("");
      if (syncStoredStatus(next.status)) onStatusChange();
    },
    [onStatusChange],
  );

  useEffect(() => {
    let active = true;
    fetchVerification()
      .then((next) => {
        if (active) apply(next);
      })
      .catch((err: unknown) => {
        if (active) setLoadError(apiErrorMessage(err, t("owner.verification.loadFailed")));
      });
    return () => {
      active = false;
    };
  }, [fetchVerification, apply, t]);

  const docSettings = settings.documentVerification;
  const requirements: Requirements = {
    requireGovernmentId: data?.requirements?.requireGovernmentId ?? docSettings.requireGovernmentId,
    requireProofOfAuthority: data?.requirements?.requireProofOfAuthority ?? docSettings.requireProofOfAuthority,
    acceptPdf: data?.requirements?.acceptPdf ?? docSettings.acceptPdf,
    maxMB: data?.requirements?.maxMB ?? settings.uploads.documentMaxMB,
  };
  const accept = ["image/jpeg", "image/png", "image/webp", ...(requirements.acceptPdf ? ["application/pdf"] : [])].join(",");

  function checkFile(file: File | null): string {
    if (!file) return "";
    const allowed = accept.split(",");
    if (file.type && !allowed.includes(file.type)) {
      return requirements.acceptPdf ? t("owner.verification.typeWithPdf") : t("owner.verification.typeImagesOnly");
    }
    if (file.size > requirements.maxMB * 1024 * 1024) {
      return t("owner.verification.tooLarge", { name: file.name, mb: requirements.maxMB });
    }
    return "";
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFormMessage("");
    setSuccessMessage("");

    if (requirements.requireGovernmentId && !idFile) {
      setFormMessage(t("owner.verification.chooseId"));
      return;
    }
    if (requirements.requireProofOfAuthority && !authorityFile) {
      setFormMessage(t("owner.verification.chooseAuthority"));
      return;
    }
    if (!idFile && !authorityFile) {
      setFormMessage(t("owner.verification.chooseAny"));
      return;
    }
    const problem = checkFile(idFile) || checkFile(authorityFile);
    if (problem) {
      setFormMessage(problem);
      return;
    }

    setSubmitting(true);
    try {
      const body = new FormData();
      if (idFile) body.append("idDocument", idFile);
      if (authorityFile) body.append("authorityDocument", authorityFile);
      await api.post("/verification", body);
      setIdFile(null);
      setAuthorityFile(null);
      setReplacing(false);
      setFilesGone(false);
      setSuccessMessage(t("owner.verification.submitted"));
      apply(await fetchVerification());
    } catch (err: unknown) {
      setFormMessage(apiErrorMessage(err, t("owner.verification.submitFailed")));
    } finally {
      setSubmitting(false);
    }
  }

  async function openMine(kind: DocKind) {
    setFileMessage("");
    try {
      const response = await api.get<Blob>(`/verification/files/me/${kind}`, { responseType: "blob" });
      const url = URL.createObjectURL(response.data);
      window.open(url, "_blank", "noopener,noreferrer");
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err: unknown) {
      const status = apiErrorStatus(err);
      if (status === 404 || status === 410) {
        setFilesGone(true);
        setFileMessage(t("owner.verification.fileGone"));
      } else {
        setFileMessage(apiErrorMessage(err, t("owner.verification.fileOpenFailed")));
      }
    }
  }

  if (loadError && !data) {
    return (
      <section className="ovp sw-card" aria-live="polite">
        <p className="ovp__muted">{loadError}</p>
      </section>
    );
  }

  if (!data) {
    return (
      <section className="ovp sw-card" aria-busy="true">
        <p className="ovp__muted">{t("owner.verification.loading")}</p>
      </section>
    );
  }

  const v = data.verification;
  const hasId = Boolean(v?.hasIdDocument);
  const hasAuthority = Boolean(v?.hasAuthorityDocument);
  const submitted = hasId || hasAuthority || Boolean(v?.submittedAt);
  const purgedAt = v?.documentsPurgedAt;
  const documentsDeleted = Boolean(purgedAt) || (data.status === "active" && !hasId && !hasAuthority) || filesGone;
  const canResubmitRejected = data.canResubmit ?? docSettings.allowResubmissionAfterRejection;
  const awaitingReview = data.status === "pending" && submitted && !v?.revisionRequested;
  const canSubmit = data.status === "pending" || (data.status === "rejected" && canResubmitRejected);
  const showForm =
    canSubmit && (!submitted || Boolean(v?.revisionRequested) || data.status === "rejected" || replacing);
  const deletedDate = purgedAt ?? v?.approvedAt;

  return (
    <section className="ovp sw-card" aria-labelledby="ovp-title">
      <div className="ovp__head">
        <h2 id="ovp-title" className="ovp__title">{t("owner.verification.title")}</h2>
        <span className={`sw-badge ${statusBadge(data.status)}`}>{t(`owner.verification.status.${data.status}`)}</span>
      </div>

      {data.status === "active" && (
        <div className="ovp__banner ovp__banner--good" role="status">
          {t("owner.verification.activeText")}
          {v?.approvedAt ? ` ${t("owner.verification.approvedOn", { date: formatDate(v.approvedAt) })}` : ""}
        </div>
      )}

      {data.status === "suspended" && (
        <div className="ovp__banner ovp__banner--bad" role="status">
          {t("owner.verification.suspendedText")}
          {v?.reviewNote ? ` ${t("owner.verification.reason", { reason: v.reviewNote })}` : ""}
        </div>
      )}

      {data.status === "archived" && (
        <div className="ovp__banner ovp__banner--bad" role="status">{t("owner.verification.archivedText")}</div>
      )}

      {data.status === "rejected" && (
        <div className="ovp__banner ovp__banner--bad" role="status">
          <p>
            {t("owner.verification.rejectedText")}
            {v?.rejectedAt ? ` (${formatDate(v.rejectedAt)})` : ""}
          </p>
          {v?.reviewNote && <p className="ovp__reason">{t("owner.verification.reason", { reason: v.reviewNote })}</p>}
          <p>{canResubmitRejected ? t("owner.verification.canResubmit") : t("owner.verification.cannotResubmit")}</p>
          {!canResubmitRejected && onNavigate && (
            <button type="button" className="sw-btn sw-btn--secondary sw-btn--sm" onClick={() => onNavigate("help")}>
              {t("owner.verification.contactSupport")}
            </button>
          )}
        </div>
      )}

      {data.status === "pending" && v?.revisionRequested && (
        <div className="ovp__banner ovp__banner--warn" role="status">
          {t("owner.verification.revisionText")}
          {v.reviewNote ? ` ${t("owner.verification.note", { note: v.reviewNote })}` : ""}
        </div>
      )}

      {awaitingReview && (
        <div className="ovp__banner ovp__banner--warn" role="status">
          {v?.submittedAt
            ? t("owner.verification.awaitingSince", { date: formatDate(v.submittedAt) })
            : t("owner.verification.awaiting")}
        </div>
      )}

      {data.status === "pending" && !submitted && (
        <div className="ovp__banner ovp__banner--warn" role="status">{t("owner.verification.submitPrompt")}</div>
      )}

      {documentsDeleted && data.status === "active" ? (
        <p className="ovp__muted">
          {deletedDate
            ? t("owner.verification.deletedOn", { date: formatDate(deletedDate) })
            : t("owner.verification.deleted")}
        </p>
      ) : (
        (hasId || hasAuthority) && !filesGone && (
          <div className="ovp__files">
            {hasId && (
              <button type="button" className="sw-btn sw-btn--ghost sw-btn--sm" onClick={() => void openMine("id")}>
                {t("owner.verification.viewId")}
              </button>
            )}
            {hasAuthority && (
              <button type="button" className="sw-btn sw-btn--ghost sw-btn--sm" onClick={() => void openMine("authority")}>
                {t("owner.verification.viewProof")}
              </button>
            )}
          </div>
        )
      )}
      <div aria-live="polite">
        {fileMessage && <p className="ovp__muted">{fileMessage}</p>}
        {successMessage && <p className="ovp__success">{successMessage}</p>}
      </div>

      {awaitingReview && !replacing && (
        <div>
          <button type="button" className="sw-btn sw-btn--secondary sw-btn--sm" onClick={() => setReplacing(true)}>
            {t("owner.verification.replace")}
          </button>
        </div>
      )}

      {showForm && (
        <form className="ovp__form" onSubmit={handleSubmit} noValidate>
          <p className="ovp__notice">
            {requirements.acceptPdf
              ? t("owner.verification.formIntroPdf", { mb: requirements.maxMB })
              : t("owner.verification.formIntroImages", { mb: requirements.maxMB })}
          </p>

          <div className="sw-field">
            <label htmlFor="ovp-id" className="sw-field__label">
              {t(requirements.requireGovernmentId ? "common.requiredSuffix" : "common.optionalSuffix", {
                label: t("owner.verification.idLabel"),
              })}
            </label>
            <input
              id="ovp-id"
              className="sw-input ovp__file"
              type="file"
              accept={accept}
              aria-describedby="ovp-id-hint"
              onChange={(e) => setIdFile(e.target.files?.[0] ?? null)}
            />
            <span id="ovp-id-hint" className="sw-field__hint">{t("owner.verification.idHint")}</span>
          </div>

          <div className="sw-field">
            <label htmlFor="ovp-authority" className="sw-field__label">
              {t(requirements.requireProofOfAuthority ? "common.requiredSuffix" : "common.optionalSuffix", {
                label: t("owner.verification.authorityLabel"),
              })}
            </label>
            <input
              id="ovp-authority"
              className="sw-input ovp__file"
              type="file"
              accept={accept}
              aria-describedby="ovp-authority-hint"
              onChange={(e) => setAuthorityFile(e.target.files?.[0] ?? null)}
            />
            <span id="ovp-authority-hint" className="sw-field__hint">{t("owner.verification.authorityHint")}</span>
          </div>

          <p className="ovp__muted">{t("owner.verification.deletionNote")}</p>

          <div aria-live="assertive">{formMessage && <p className="sw-field__error ovp__error">{formMessage}</p>}</div>

          <div>
            <button type="submit" className="sw-btn sw-btn--primary" disabled={submitting}>
              {submitting
                ? t("owner.verification.submitting")
                : submitted
                  ? t("owner.verification.resubmit")
                  : t("owner.verification.submit")}
            </button>
            {replacing && (
              <button
                type="button"
                className="sw-btn sw-btn--ghost"
                onClick={() => setReplacing(false)}
                disabled={submitting}
              >
                {t("common.cancel")}
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}

function statusBadge(status: OwnerStatus): string {
  if (status === "active") return "sw-badge--success";
  if (status === "pending") return "sw-badge--warning";
  if (status === "archived") return "sw-badge--neutral";
  return "sw-badge--danger";
}

export default OwnerVerificationPanel;
