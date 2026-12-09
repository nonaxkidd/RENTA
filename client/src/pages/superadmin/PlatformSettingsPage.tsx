import { useEffect, useState } from "react";
import api from "../../services/api";
import { apiErrorMessage } from "../../lib/apiError";
import { Icon } from "../../components/shell/icons";
import { useToast } from "../../components/ui/Toast";
import { useI18n } from "../../i18n/I18nProvider";
import type { PlatformSettings, PlatformSettingsSection } from "../../types/api";
import { PageHeader, LoadingBlock, LoadError } from "./saComponents";

const SECTIONS: { id: PlatformSettingsSection; title: string; description: string }[] = [
  { id: "branding", title: "Branding and contact", description: "Platform identity and support contact details." },
  { id: "reservations", title: "Reservation policies", description: "Rules used by the reservation and payment workflows." },
  { id: "uploads", title: "Upload limits", description: "Maximum file sizes for listings, documents, and tours." },
  { id: "listingVerification", title: "Listing verification", description: "Requirements applied before listings are approved." },
  { id: "documentVerification", title: "Owner document verification", description: "Required documents and resubmission rules." },
  { id: "accountInactivity", title: "Account inactivity and sessions", description: "Session lifetime and inactivity policies." },
  { id: "notifications", title: "Platform notifications", description: "Global delivery switches and platform announcements." },
  { id: "security", title: "Security policies", description: "Password requirements and administrative security." },
];

function labelFor(key: string) { return key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()); }
function updatePath(source: Record<string, unknown>, path: string[], value: unknown): Record<string, unknown> {
  const [head, ...tail] = path;
  if (!head) return source;
  return { ...source, [head]: tail.length ? updatePath((source[head] && typeof source[head] === "object" ? source[head] : {}) as Record<string, unknown>, tail, value) : value };
}

function SettingFields({ value, path, onChange }: { value: unknown; path: string[]; onChange(path: string[], value: unknown): void }) {
  if (Array.isArray(value)) {
    return <label className="sw-field sa-setting-field"><span className="sw-field__label">{labelFor(path[path.length - 1] ?? "Values")}</span><input className="sw-input" value={value.join(", ")} onChange={(event) => onChange(path, event.target.value.split(",").map((item) => item.trim()).filter(Boolean))} /></label>;
  }
  if (value && typeof value === "object") {
    return <fieldset className="sa-settings-group"><legend>{labelFor(path[path.length - 1] ?? "Settings")}</legend>{Object.entries(value as Record<string, unknown>).map(([key, child]) => <SettingFields key={key} value={child} path={[...path, key]} onChange={onChange} />)}</fieldset>;
  }
  const key = path[path.length - 1] ?? "";
  if (key === "maxSuperAdmins") return null;
  if (typeof value === "boolean") return <label className="sa-setting-toggle"><span>{labelFor(key)}</span><input type="checkbox" checked={value} onChange={(event) => onChange(path, event.target.checked)} /></label>;
  if (typeof value === "number") return <label className="sw-field sa-setting-field"><span className="sw-field__label">{labelFor(key)}</span><input className="sw-input" type="number" min={0} value={value} onChange={(event) => onChange(path, Number(event.target.value))} /></label>;
  return <label className="sw-field sa-setting-field"><span className="sw-field__label">{labelFor(key)}</span><input className="sw-input" value={typeof value === "string" ? value : ""} onChange={(event) => onChange(path, event.target.value)} /></label>;
}

export default function PlatformSettingsPage() {
  const { t } = useI18n();
  const toast = useToast();
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [active, setActive] = useState<PlatformSettingsSection>("branding");
  const [actorPassword, setActorPassword] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [updatedAt, setUpdatedAt] = useState("");
  async function load() {
    setLoading(true); setError("");
    try { const { data } = await api.get("/superadmin/settings"); setSettings(data.settings as PlatformSettings); setUpdatedAt(data.updatedAt || ""); }
    catch (err) { setError(apiErrorMessage(err, "Could not load platform settings.")); }
    finally { setLoading(false); }
  }
  useEffect(() => {
    let active = true;
    api.get("/superadmin/settings").then(({ data }) => {
      if (!active) return;
      setSettings(data.settings as PlatformSettings);
      setUpdatedAt(data.updatedAt || "");
      setError("");
    }).catch((err) => {
      if (active) setError(apiErrorMessage(err, "Could not load platform settings."));
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const selected = SECTIONS.find((item) => item.id === active)!;
  function change(path: string[], value: unknown) {
    if (!settings) return;
    setSettings((current) => current ? ({ ...current, [active]: updatePath(current[active] as unknown as Record<string, unknown>, path, value) }) as PlatformSettings : current);
  }
  async function save() {
    if (!settings) return;
    setSaving(true); setError("");
    try {
      const body: { values: unknown; actorPassword?: string } = { values: settings[active] };
      if (active === "security" || active === "accountInactivity") body.actorPassword = actorPassword;
      const { data } = await api.patch(`/superadmin/settings/${active}`, body);
      setSettings(data.settings as PlatformSettings);
      setActorPassword("");
      toast.show("Platform settings saved.", "success");
    } catch (err) { setError(apiErrorMessage(err, "Could not save platform settings.")); }
    finally { setSaving(false); }
  }
  return <div className="sa-page">
    <PageHeader eyebrow={t("superadmin.eyebrow")} title="Platform settings" subtitle="Manage RENTA-wide rules. Changes affect every account and should be reviewed before saving." actions={<button className="sw-btn sw-btn--secondary" type="button" onClick={() => void load()} disabled={loading}><Icon name="refresh" size={16} /> Refresh</button>} />
    {error ? <LoadError message={error} onRetry={() => void load()} /> : null}
    {loading && !settings ? <LoadingBlock rows={5} /> : null}
    {settings ? <div className="sa-settings-layout"><nav className="sa-settings-nav" aria-label="Platform settings sections">{SECTIONS.map((item) => <button type="button" key={item.id} className={active === item.id ? "is-active" : ""} onClick={() => setActive(item.id)}>{item.title}</button>)}</nav><section className="sa-settings-editor"><header><h2>{selected.title}</h2><p>{selected.description}</p></header><div className="sa-settings-fields"><SettingFields value={settings[active]} path={[]} onChange={change} /></div>{active === "security" || active === "accountInactivity" ? <label className="sw-field sa-setting-field"><span className="sw-field__label">Confirm your password</span><input className="sw-input" type="password" autoComplete="current-password" value={actorPassword} onChange={(event) => setActorPassword(event.target.value)} /></label> : null}<div className="sa-settings-actions"><span>{updatedAt ? `Last updated ${new Date(updatedAt).toLocaleString()}` : ""}</span><button className="sw-btn sw-btn--primary" type="button" onClick={() => void save()} disabled={saving || ((active === "security" || active === "accountInactivity") && !actorPassword)}>{saving ? "Saving…" : "Save changes"}</button></div></section></div> : null}
  </div>;
}
