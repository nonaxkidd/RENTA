// Admin support inbox: GET /admin/support-requests (filters, search, pages) and
// PATCH /admin/support-requests/:id (status + resolution note).
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import api from "../../services/api";
import Modal from "../../components/ui/Modal";
import { useI18n } from "../../i18n/I18nProvider";
import { apiErrorMessage } from "../../lib/apiError";
import type {
  SupportRequestInfo,
  SupportRequestStatus,
  SupportRequestType,
  SupportRequestsResponse,
} from "../../types/api";
import { roleKey, safeHref, type BadgeTone } from "./adminShared";
import { useAdminData } from "./useAdminData";

export interface SupportRequestsProps {
  onOpenCountChange?(n: number): void;
}

const STATUSES: readonly SupportRequestStatus[] = ["open", "in_progress", "resolved", "declined"];
const TYPES: readonly SupportRequestType[] = ["problem", "question", "account_deactivation", "account_deletion"];
const NOTE_MAX = 1000;

const STATUS_TONE: Record<SupportRequestStatus, BadgeTone> = {
  open: "warning",
  in_progress: "info",
  resolved: "success",
  declined: "neutral",
};

function typeTone(type: SupportRequestType): BadgeTone {
  return type === "account_deactivation" || type === "account_deletion" ? "danger" : "neutral";
}

function asStatus(value: string): SupportRequestStatus | "" {
  return STATUSES.find((status) => status === value) ?? "";
}

function asType(value: string): SupportRequestType | "" {
  return TYPES.find((type) => type === value) ?? "";
}

export default function SupportRequests({ onOpenCountChange }: SupportRequestsProps) {
  const { t, formatDateTime, formatNumber } = useI18n();
  const [status, setStatus] = useState<SupportRequestStatus | "">("");
  const [type, setType] = useState<SupportRequestType | "">("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<SupportRequestInfo | null>(null);
  const [notice, setNotice] = useState("");

  // Debounced search: typing waits 300 ms before asking the server.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = searchInput.trim();
      setSearch((current) => {
        if (current !== next) setPage(1);
        return next;
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (type) params.set("type", type);
  if (search) params.set("search", search);
  params.set("page", String(page));
  const list = useAdminData<SupportRequestsResponse>(`/admin/support-requests?${params.toString()}`, true);
  const data = list.data;

  useEffect(() => {
    if (data && typeof data.openCount === "number") onOpenCountChange?.(data.openCount);
  }, [data, onOpenCountChange]);

  const requests = data?.requests ?? [];
  const pages = Math.max(1, data?.pages ?? 1);
  const filtered = Boolean(status || type || search);

  return (
    <div className="adm-view">
      <header className="sw-page-header">
        <div>
          <p className="sw-page-header__eyebrow">{t("admin.eyebrow.manage")}</p>
          <h1 className="sw-page-header__title">{t("nav.supportRequests")}</h1>
          <p className="sw-page-header__subtitle">{t("admin.support.subtitle")}</p>
        </div>
      </header>

      <div className="sw-toolbar adm-toolbar" data-print-hide>
        <div className="sw-field">
          <label className="sw-field__label" htmlFor="adm-support-search">{t("common.search")}</label>
          <input
            id="adm-support-search"
            className="sw-input"
            type="search"
            value={searchInput}
            placeholder={t("admin.support.searchPlaceholder")}
            onChange={(event) => setSearchInput(event.target.value)}
          />
        </div>
        <div className="sw-field">
          <label className="sw-field__label" htmlFor="adm-support-status">{t("common.status")}</label>
          <select
            id="adm-support-status"
            className="sw-select"
            value={status}
            onChange={(event) => {
              setStatus(asStatus(event.target.value));
              setPage(1);
            }}
          >
            <option value="">{t("admin.support.allStatuses")}</option>
            {STATUSES.map((value) => (
              <option key={value} value={value}>
                {t(`admin.support.status.${value}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="sw-field">
          <label className="sw-field__label" htmlFor="adm-support-type">{t("common.type")}</label>
          <select
            id="adm-support-type"
            className="sw-select"
            value={type}
            onChange={(event) => {
              setType(asType(event.target.value));
              setPage(1);
            }}
          >
            <option value="">{t("admin.support.allTypes")}</option>
            {TYPES.map((value) => (
              <option key={value} value={value}>
                {t(`admin.support.type.${value}`)}
              </option>
            ))}
          </select>
        </div>
        {filtered ? (
          <button
            type="button"
            className="sw-btn sw-btn--ghost adm-toolbar__end"
            onClick={() => {
              setStatus("");
              setType("");
              setSearchInput("");
              setSearch("");
              setPage(1);
            }}
          >
            {t("common.clearFilters")}
          </button>
        ) : null}
      </div>

      <div aria-live="polite">
        {notice ? (
          <p className="adm-alert adm-alert--success" role="status">
            {notice}
          </p>
        ) : null}
      </div>

      {list.error ? (
        <div className="sw-empty" role="alert">
          <p className="sw-empty__title">{list.error}</p>
          <button type="button" className="sw-btn sw-btn--secondary" onClick={list.reload}>
            {t("common.retry")}
          </button>
        </div>
      ) : !data ? (
        <p className="adm-meta" aria-busy="true">{t("common.loading")}</p>
      ) : requests.length === 0 ? (
        <div className="sw-empty">
          <p className="sw-empty__title">{filtered ? t("admin.support.emptyFiltered") : t("admin.support.empty")}</p>
          <p className="sw-empty__text">{t("admin.support.emptyText")}</p>
        </div>
      ) : (
        <>
          <p className="adm-meta">
            {t("admin.support.summary", { total: formatNumber(data.total), open: formatNumber(data.openCount) })}
          </p>
          <div className="sw-table-wrap">
            <table className="sw-table" aria-busy={list.loading}>
              <thead>
                <tr>
                  <th scope="col">{t("admin.support.subject")}</th>
                  <th scope="col">{t("admin.support.from")}</th>
                  <th scope="col">{t("common.type")}</th>
                  <th scope="col">{t("common.status")}</th>
                  <th scope="col">{t("admin.support.received")}</th>
                </tr>
              </thead>
              <tbody>
                {requests.map((request) => (
                  <tr key={request._id}>
                    <td>
                      <button type="button" className="adm-link" onClick={() => setSelected(request)}>
                        {request.subject}
                      </button>
                    </td>
                    <td>
                      <span className="adm-cell-strong">{request.userName}</span>
                      <span className="adm-cell-sub">
                        {request.userEmail}
                        {roleKey(request.userRole) ? ` · ${t(roleKey(request.userRole) ?? "")}` : ""}
                      </span>
                    </td>
                    <td>
                      <span className={`sw-badge sw-badge--${typeTone(request.type)}`}>
                        {t(`admin.support.type.${request.type}`)}
                      </span>
                    </td>
                    <td>
                      <span className={`sw-badge sw-badge--${STATUS_TONE[request.status] ?? "neutral"}`}>
                        {t(`admin.support.status.${request.status}`)}
                      </span>
                    </td>
                    <td className="adm-nowrap">{formatDateTime(request.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pages > 1 ? (
            <nav className="sw-pagination" aria-label={t("admin.support.pagination")} data-print-hide>
              <button
                type="button"
                className="sw-btn sw-btn--secondary sw-btn--sm"
                disabled={page <= 1 || list.loading}
                onClick={() => setPage((value) => Math.max(1, value - 1))}
              >
                {t("common.previous")}
              </button>
              <span aria-live="polite">{t("common.pageOf", { page: data.page ?? page, pages })}</span>
              <button
                type="button"
                className="sw-btn sw-btn--secondary sw-btn--sm"
                disabled={page >= pages || list.loading}
                onClick={() => setPage((value) => Math.min(pages, value + 1))}
              >
                {t("common.next")}
              </button>
            </nav>
          ) : null}
        </>
      )}

      {selected ? (
        <SupportRequestDetail
          key={selected._id}
          request={selected}
          onClose={() => setSelected(null)}
          onSaved={(message) => {
            setSelected(null);
            setNotice(message);
            list.reload();
          }}
        />
      ) : null}
    </div>
  );
}

function SupportRequestDetail({
  request,
  onClose,
  onSaved,
}: {
  request: SupportRequestInfo;
  onClose(): void;
  onSaved(message: string): void;
}) {
  const { t, formatDateTime } = useI18n();
  const [status, setStatus] = useState<SupportRequestStatus>(request.status);
  const [note, setNote] = useState(request.resolutionNote ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pageHref = safeHref(request.pageUrl);
  const formId = `adm-support-form-${request._id}`;
  const unchanged = status === request.status && note.trim() === (request.resolutionNote ?? "").trim();

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (unchanged) {
      setError(t("admin.edit.noChanges"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const body: Record<string, unknown> = { status };
      if (note.trim()) body.resolutionNote = note.trim();
      await api.patch(`/admin/support-requests/${request._id}`, body);
      onSaved(t("admin.support.saved", { subject: request.subject }));
    } catch (err) {
      setError(apiErrorMessage(err, t("admin.support.saveError")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      size="lg"
      title={request.subject}
      onClose={() => {
        if (!busy) onClose();
      }}
      footer={
        <>
          <button type="button" className="sw-btn sw-btn--secondary" onClick={onClose} disabled={busy}>
            {t("common.cancel")}
          </button>
          <button type="submit" form={formId} className="sw-btn sw-btn--primary" disabled={busy}>
            {busy ? t("common.saving") : t("common.saveChanges")}
          </button>
        </>
      }
    >
      <dl className="adm-details">
        <div>
          <dt>{t("admin.support.from")}</dt>
          <dd>
            {request.userName} · {request.userEmail}
            {roleKey(request.userRole) ? ` · ${t(roleKey(request.userRole) ?? "")}` : ""}
          </dd>
        </div>
        <div>
          <dt>{t("common.type")}</dt>
          <dd>{t(`admin.support.type.${request.type}`)}</dd>
        </div>
        <div>
          <dt>{t("admin.support.received")}</dt>
          <dd>{formatDateTime(request.createdAt)}</dd>
        </div>
        {request.pageUrl ? (
          <div>
            <dt>{t("admin.support.page")}</dt>
            <dd className="adm-break">
              {pageHref ? (
                <a href={pageHref} target="_blank" rel="noopener noreferrer">
                  {request.pageUrl}
                </a>
              ) : (
                request.pageUrl
              )}
            </dd>
          </div>
        ) : null}
        {request.handledByName ? (
          <div>
            <dt>{t("admin.support.handledBy")}</dt>
            <dd>
              {request.handledAt
                ? t("admin.support.handledByOn", { name: request.handledByName, date: formatDateTime(request.handledAt) })
                : request.handledByName}
            </dd>
          </div>
        ) : null}
      </dl>

      <h3 className="adm-subheading">{t("admin.support.message")}</h3>
      <p className="adm-message">{request.message}</p>

      <form id={formId} className="adm-edit" onSubmit={(event) => void handleSubmit(event)}>
        <div className="sw-field">
          <label className="sw-field__label" htmlFor={`${formId}-status`}>{t("common.status")}</label>
          <select
            id={`${formId}-status`}
            className="sw-select"
            value={status}
            disabled={busy}
            onChange={(event) => setStatus(asStatus(event.target.value) || request.status)}
          >
            {STATUSES.map((value) => (
              <option key={value} value={value}>
                {t(`admin.support.status.${value}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="sw-field">
          <label className="sw-field__label" htmlFor={`${formId}-note`}>
            {t("common.optionalSuffix", { label: t("admin.support.resolutionNote") })}
          </label>
          <textarea
            id={`${formId}-note`}
            className="sw-textarea"
            rows={4}
            maxLength={NOTE_MAX}
            value={note}
            disabled={busy}
            onChange={(event) => setNote(event.target.value)}
          />
          <p className="sw-field__hint">{t("admin.support.resolutionHint", { max: NOTE_MAX })}</p>
        </div>
        <div aria-live="assertive">
          {error ? (
            <p className="adm-alert adm-alert--error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      </form>
    </Modal>
  );
}
