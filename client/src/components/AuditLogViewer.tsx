import { useEffect, useState } from "react";
import api from "../services/api";
import { useI18n } from "../i18n/I18nProvider";
import type { AuditEntry, AuditResponse } from "../types/api";
import { Icon } from "./shell/icons";

export interface AuditLogViewerProps {
  endpoint: "/admin/audit" | "/superadmin/audit";
  compact?: boolean;
  title?: string;
  showSeverity?: boolean;
  initialFilters?: Partial<{ category: string; mine: boolean }>;
}

export default function AuditLogViewer({ endpoint, compact = false, title = "Audit log" }: AuditLogViewerProps) {
  const { formatDateTime } = useI18n();
  const [search, setSearch] = useState("");
  const [targetType, setTargetType] = useState("");
  const [action, setAction] = useState("");
  const [actor, setActor] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const params = new URLSearchParams();
  if (search.trim()) params.set("search", search.trim());
  if (targetType) params.set("targetType", targetType);
  if (action) params.set("action", action);
  if (actor) params.set("actor", actor);
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  const requestUrl = `${endpoint}?${params.toString()}`;
  const [state, setState] = useState<{ key: string; result: AuditResponse | null; error: string }>({ key: "", result: null, error: "" });
  useEffect(() => {
    let active = true;
    api.get(requestUrl).then(({ data }) => {
      if (!active) return;
      setState({ key: requestUrl, error: "", result: { entries: Array.isArray(data?.entries) ? data.entries : [], total: Number(data?.total) || 0, page: 1, pages: 1, actions: Array.isArray(data?.actions) ? data.actions : [], actors: Array.isArray(data?.actors) ? data.actors : [], categories: Array.isArray(data?.categories) ? data.categories : [] } });
    }).catch((err) => { if (active) setState({ key: requestUrl, result: null, error: err?.response?.data?.message || "Could not load audit records." }); });
    return () => { active = false; };
  }, [requestUrl]);
  const current = state.key === requestUrl;
  const loading = !current;
  const error = current ? state.error : "";
  const result = current ? state.result : null;
  const entries: AuditEntry[] = result?.entries ?? [];
  return <section className={`audit-viewer${compact ? " audit-viewer--compact" : ""}`}>
    {title ? <h2>{title}</h2> : null}
    <div className="sw-toolbar audit-viewer__filters" role="search">
      <label className="sw-field"><span className="sw-field__label">Search activity</span><input className="sw-input" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Actor, action, target, or reason" /></label>
      <label className="sw-field"><span className="sw-field__label">Target type</span><select className="sw-select" value={targetType} onChange={(event) => setTargetType(event.target.value)}><option value="">All targets</option><option value="owner">Owner</option><option value="listing">Listing</option><option value="user">User</option></select></label>
      {result?.actions?.length ? <label className="sw-field"><span className="sw-field__label">Action</span><select className="sw-select" value={action} onChange={(event) => setAction(event.target.value)}><option value="">All actions</option>{result.actions.map((item) => <option key={item} value={item}>{item}</option>)}</select></label> : null}
      {endpoint === "/superadmin/audit" && result?.actors?.length ? <label className="sw-field"><span className="sw-field__label">Performed by</span><select className="sw-select" value={actor} onChange={(event) => setActor(event.target.value)}><option value="">All administrators</option>{result.actors.map((item) => { const name = typeof item === "string" ? item : item.name; return <option key={name} value={name}>{name}</option>; })}</select></label> : null}
      <label className="sw-field"><span className="sw-field__label">From</span><input className="sw-input" type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
      <label className="sw-field"><span className="sw-field__label">To</span><input className="sw-input" type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
      <button className="sw-btn sw-btn--ghost" type="button" onClick={() => { setSearch(""); setTargetType(""); setAction(""); setActor(""); setFrom(""); setTo(""); }}><Icon name="refresh" size={15} /> Clear</button>
    </div>
    {loading ? <p className="sw-muted">Loading audit records…</p> : null}
    {error ? <p className="rset-error" role="alert">{error}</p> : null}
    {!loading && !error && entries.length === 0 ? <div className="sw-empty"><p className="sw-empty__title">No matching activity</p></div> : null}
    {entries.length ? <div className="sw-table-wrap"><table className="sw-table"><thead><tr><th>When</th><th>Performed by</th><th>Action</th><th>Target</th><th>Reason / details</th></tr></thead><tbody>{entries.map((entry) => <tr key={entry._id}><td>{formatDateTime(entry.createdAt)}</td><td>{entry.actorName}</td><td>{entry.action}</td><td>{entry.targetLabel || entry.targetType}</td><td>{entry.note || "—"}</td></tr>)}</tbody></table></div> : null}
    {result ? <p className="audit-viewer__count">{result.total.toLocaleString()} record(s)</p> : null}
  </section>;
}
