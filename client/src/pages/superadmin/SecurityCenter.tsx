import { useState } from "react";
import api from "../../services/api";
import { useI18n } from "../../i18n/I18nProvider";
import { apiErrorMessage } from "../../lib/apiError";
import type { AdminSessionInfo, LoginEventInfo, SuspiciousFlag } from "../../types/api";
import { bool, isRecord, list, optStr, str, useResource } from "./saCommon";
import { ConfirmAction, EmptyState, LoadError, LoadingBlock, PageHeader, SeverityBadge, StatusBadge } from "./saComponents";

function normalizeEvents(raw: unknown): LoginEventInfo[] { return list(isRecord(raw) ? raw.events : []).filter(isRecord).map((item) => ({ _id: str(item._id), success: bool(item.success), reason: str(item.reason, "blocked") as LoginEventInfo["reason"], email: optStr(item.email), role: optStr(item.role), ip: optStr(item.ip), userAgent: optStr(item.userAgent), createdAt: str(item.createdAt) })); }
function normalizeSessions(raw: unknown): AdminSessionInfo[] { return list(isRecord(raw) ? raw.sessions : []).filter(isRecord).map((item) => { const user = isRecord(item.user) ? item.user : {}; return { sid: str(item.sid), createdAt: str(item.createdAt), lastSeenAt: str(item.lastSeenAt), expiresAt: optStr(item.expiresAt), ip: optStr(item.ip), userAgent: optStr(item.userAgent), current: bool(item.current), user: { _id: str(user._id), name: str(user.name), email: str(user.email), role: str(user.role, "tenant") as AdminSessionInfo["user"]["role"] } }; }); }
function normalizeFlags(raw: unknown): SuspiciousFlag[] { return list(isRecord(raw) ? raw.flags : []).filter(isRecord).map((item) => ({ id: str(item.id), type: str(item.type) as SuspiciousFlag["type"], severity: str(item.severity, "info") as SuspiciousFlag["severity"], title: str(item.title), detail: str(item.detail), userId: optStr(item.userId), email: optStr(item.email), ip: optStr(item.ip), count: typeof item.count === "number" ? item.count : 0, lastSeenAt: str(item.lastSeenAt) })); }

export default function SecurityCenter() {
  const { formatDateTime } = useI18n();
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("all");
  const [outcome, setOutcome] = useState("all");
  const [confirmSid, setConfirmSid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const q = new URLSearchParams(); if (search.trim()) q.set("search", search.trim()); if (role !== "all") q.set("role", role);
  const events = useResource(`/superadmin/security/login-events?${q.toString()}${outcome === "all" ? "" : `&outcome=${outcome}`}`, normalizeEvents);
  const sessions = useResource(`/superadmin/security/sessions?${q.toString()}`, normalizeSessions);
  const flags = useResource("/superadmin/security/suspicious", normalizeFlags);
  async function revoke() {
    if (!confirmSid) return;
    setBusy(true); setError("");
    try { await api.delete(`/superadmin/security/sessions/${encodeURIComponent(confirmSid)}`); setConfirmSid(null); sessions.reload(); }
    catch (err) { setError(apiErrorMessage(err, "Could not end this session.")); }
    finally { setBusy(false); }
  }
  return <div className="sa-page">
    <PageHeader eyebrow="SECURITY" title="Security center" subtitle="Review sign-in activity, active sessions, and suspicious account behavior." actions={<button className="sw-btn sw-btn--secondary" type="button" onClick={() => { events.reload(); sessions.reload(); flags.reload(); }}>Refresh</button>} />
    {error ? <p className="rset-error" role="alert">{error}</p> : null}
    <section className="sa-security-section"><h2>Suspicious activity</h2>{flags.error ? <LoadError message={flags.error} onRetry={flags.reload} /> : null}{flags.loading ? <LoadingBlock rows={2} /> : null}{flags.data?.length ? <div className="sa-security-flags">{flags.data.map((flag) => <article key={flag.id} className="sa-security-flag"><SeverityBadge severity={flag.severity} /><strong>{flag.title}</strong><p>{flag.detail}</p><span>{flag.email || flag.ip || "Platform activity"} · {flag.count} event(s)</span></article>)}</div> : !flags.loading ? <EmptyState title="No suspicious activity flagged" /> : null}</section>
    <section className="sa-security-section"><h2>Active sessions</h2><div className="sw-toolbar"><label className="sw-field"><span className="sw-field__label">Search</span><input className="sw-input" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, email, or IP address" /></label><label className="sw-field"><span className="sw-field__label">Role</span><select className="sw-select" value={role} onChange={(event) => setRole(event.target.value)}><option value="all">All roles</option><option value="tenant">Tenant</option><option value="owner">Owner</option><option value="admin">Admin</option><option value="superadmin">Super Admin</option></select></label></div>{sessions.error ? <LoadError message={sessions.error} onRetry={sessions.reload} /> : null}{sessions.loading ? <LoadingBlock rows={3} /> : null}{sessions.data?.length ? <div className="sw-table-wrap"><table className="sw-table"><thead><tr><th>Account</th><th>Role</th><th>Last active</th><th>IP address</th><th>Device</th><th>Action</th></tr></thead><tbody>{sessions.data.map((session) => <tr key={session.sid}><td>{session.user.name}<small className="sa-meta">{session.user.email}</small></td><td>{session.user.role}</td><td>{formatDateTime(session.lastSeenAt)}{session.current ? <span className="sw-badge sw-badge--success">Current</span> : null}</td><td>{session.ip || "—"}</td><td>{session.userAgent || "Unknown device"}</td><td><button type="button" className="sw-btn sw-btn--danger sw-btn--sm" disabled={session.current} onClick={() => setConfirmSid(session.sid)}>End session</button></td></tr>)}</tbody></table></div> : !sessions.loading ? <EmptyState title="No active sessions found" /> : null}</section>
    <section className="sa-security-section"><h2>Recent sign-in attempts</h2><label className="sw-field"><span className="sw-field__label">Result</span><select className="sw-select" value={outcome} onChange={(event) => setOutcome(event.target.value)}><option value="all">All attempts</option><option value="success">Successful</option><option value="failure">Failed</option></select></label>{events.error ? <LoadError message={events.error} onRetry={events.reload} /> : null}{events.loading ? <LoadingBlock rows={3} /> : null}{events.data?.length ? <div className="sw-table-wrap"><table className="sw-table"><thead><tr><th>When</th><th>Account</th><th>Result</th><th>Reason</th><th>IP address</th></tr></thead><tbody>{events.data.map((event) => <tr key={event._id}><td>{formatDateTime(event.createdAt)}</td><td>{event.email || "Unknown account"}</td><td><StatusBadge status={event.success ? "active" : "rejected"} /></td><td>{event.reason.replaceAll("_", " ")}</td><td>{event.ip || "—"}</td></tr>)}</tbody></table></div> : !events.loading ? <EmptyState title="No sign-in attempts found" /> : null}</section>
    <ConfirmAction open={Boolean(confirmSid)} title="End this session?" message="The selected device will need to sign in again." confirmLabel="End session" cancelLabel="Cancel" tone="danger" busy={busy} error={error} onConfirm={() => void revoke()} onCancel={() => !busy && setConfirmSid(null)} />
  </div>;
}
