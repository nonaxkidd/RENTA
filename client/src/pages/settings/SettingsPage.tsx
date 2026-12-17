import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../../components/shell/icons";
import { useI18n } from "../../i18n/I18nProvider";
import { refreshCurrentUser, useStoredUser, type Role } from "../../lib/auth";
import { apiErrorMessage } from "../../lib/apiError";
import { usePreferences } from "../../preferences/PreferencesProvider";
import { useInstallPrompt } from "../../pwa/useInstallPrompt";
import { subscribePush, unsubscribePush, pushReasonKey } from "../../pwa/pushClient";
import api from "../../services/api";
import { usePlatform } from "../../lib/platform";
import "./settings.css";
import { mediaUrl } from "../../lib/media";

export type SettingsSectionId =
  | "account" | "ownerProfile" | "appearance" | "language" | "location"
  | "notifications" | "privacy" | "accessibility" | "activity" | "system" | "access" | "app" | "help";

export interface SettingsPageProps {
  role: Role;
  section?: string | null;
  onSectionChange(id: SettingsSectionId): void;
  onNavigate?(view: string): void;
}

const SECTIONS: { id: SettingsSectionId; label: string; icon: string; roles?: Role[] }[] = [
  { id: "account", label: "Account", icon: "user" },
  { id: "appearance", label: "Appearance", icon: "sun" },
  { id: "language", label: "Language and region", icon: "globe" },
  { id: "location", label: "Location preferences", icon: "mapPin", roles: ["tenant", "owner"] },
  { id: "notifications", label: "Notifications", icon: "bell" },
  { id: "privacy", label: "Privacy and security", icon: "shield" },
  { id: "accessibility", label: "Accessibility and display", icon: "eye" },
  { id: "activity", label: "Activity", icon: "history", roles: ["admin", "superadmin"] },
  { id: "system", label: "Platform settings", icon: "sliders", roles: ["superadmin"] },
  { id: "access", label: "Administrator access", icon: "users", roles: ["superadmin"] },
  { id: "app", label: "RENTA app and PWA", icon: "smartphone" },
  { id: "help", label: "Help and support", icon: "help" },
];

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <div className="rset-field"><div><label className="rset-label">{label}</label>{hint ? <p className="rset-hint">{hint}</p> : null}</div><div className="rset-control">{children}</div></div>;
}

function Toggle({ checked, onChange, disabled = false }: { checked: boolean; onChange(value: boolean): void; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={checked} className={`rset-switch${checked ? " is-on" : ""}`} disabled={disabled} onClick={() => onChange(!checked)}><span /></button>;
}

function Select({ value, onChange, children, label }: { value: string; onChange(value: string): void; children: ReactNode; label: string }) {
  return <select className="sw-select rset-select" aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>{children}</select>;
}

export default function SettingsPage({ role, section, onSectionChange, onNavigate }: SettingsPageProps) {
  const { t, formatDateTime } = useI18n();
  const { prefs, update, saving, error } = usePreferences();
  const currentUser = useStoredUser();
  const { settings: platformSettings } = usePlatform();
  const install = useInstallPrompt();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [pushMessage, setPushMessage] = useState("");
  const [supportSubject, setSupportSubject] = useState("");
  const [supportMessage, setSupportMessage] = useState("");
  const [profileForm, setProfileForm] = useState(() => ({ firstName: currentUser?.firstName ?? "", lastName: currentUser?.lastName ?? "", phone: currentUser?.phone ?? "" }));
  const [profileSaving, setProfileSaving] = useState(false);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [newEmail, setNewEmail] = useState("");
  const [emailPassword, setEmailPassword] = useState("");
  const [emailCode, setEmailCode] = useState("");
  const [emailCodeSent, setEmailCodeSent] = useState(false);
  const [emailBusy, setEmailBusy] = useState(false);
  const [sessions, setSessions] = useState<Array<{ sid: string; createdAt: string; lastSeenAt: string; ip?: string; userAgent?: string; current: boolean }>>([]);
  const [loginEvents, setLoginEvents] = useState<Array<{ _id: string; success: boolean; reason: string; ip?: string; userAgent?: string; createdAt: string }>>([]);
  const [privacyLoading, setPrivacyLoading] = useState(true);
  const [privacyError, setPrivacyError] = useState("");
  const [barangays, setBarangays] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    api.get("/listings/barangays").then(({ data }) => {
      if (active) setBarangays(Array.isArray(data?.barangays) ? data.barangays : []);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  const visibleSections = useMemo(() => SECTIONS.filter((item) => !item.roles || item.roles.includes(role)), [role]);
  const current = visibleSections.some((item) => item.id === section) ? section as SettingsSectionId : "account";
  const selected = visibleSections.find((item) => item.id === current) ?? visibleSections[0];

  async function reloadPrivacy() {
    try {
      const [sessionResponse, historyResponse] = await Promise.all([
        api.get("/auth/sessions"),
        api.get("/auth/login-history"),
      ]);
      setSessions(Array.isArray(sessionResponse.data?.sessions) ? sessionResponse.data.sessions : []);
      setLoginEvents(Array.isArray(historyResponse.data?.events) ? historyResponse.data.events : []);
      setPrivacyError("");
    } catch (err) {
      setPrivacyError(apiErrorMessage(err, t("settings.securityLoadFailed")));
    } finally {
      setPrivacyLoading(false);
    }
  }

  useEffect(() => {
    if (current !== "privacy") return undefined;
    let active = true;
    Promise.all([api.get("/auth/sessions"), api.get("/auth/login-history")])
      .then(([sessionResponse, historyResponse]) => {
        if (!active) return;
        setSessions(Array.isArray(sessionResponse.data?.sessions) ? sessionResponse.data.sessions : []);
        setLoginEvents(Array.isArray(historyResponse.data?.events) ? historyResponse.data.events : []);
        setPrivacyError("");
      })
      .catch((err: unknown) => {
        if (active) setPrivacyError(apiErrorMessage(err, t("settings.securityLoadFailed")));
      })
      .finally(() => {
        if (active) setPrivacyLoading(false);
      });
    return () => { active = false; };
  }, [current, t]);

  async function requestEmailChange(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setEmailBusy(true);
    setNotice("");
    try {
      const response = await api.post("/auth/email-change/request", { newEmail: newEmail.trim(), currentPassword: emailPassword });
      setEmailCodeSent(true);
      setNotice(response.data?.message || t("settings.emailCodeSent"));
    } catch (err) {
      setNotice(apiErrorMessage(err, t("settings.emailChangeFailed")));
    } finally {
      setEmailBusy(false);
    }
  }

  async function confirmEmailChange(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setEmailBusy(true);
    setNotice("");
    try {
      const response = await api.post("/auth/email-change/confirm", { newEmail: newEmail.trim(), code: emailCode.trim() });
      await refreshCurrentUser();
      setEmailCodeSent(false);
      setEmailPassword("");
      setEmailCode("");
      setNewEmail("");
      setNotice(response.data?.message || t("settings.emailUpdated"));
    } catch (err) {
      setNotice(apiErrorMessage(err, t("settings.emailChangeFailed")));
    } finally {
      setEmailBusy(false);
    }
  }

  async function endSession(sid: string) {
    setBusy(true);
    setNotice("");
    try {
      await api.delete(`/auth/sessions/${encodeURIComponent(sid)}`);
      await reloadPrivacy();
      setNotice(t("settings.sessionEnded"));
    } catch (err) {
      setNotice(apiErrorMessage(err, t("settings.sessionActionFailed")));
    } finally {
      setBusy(false);
    }
  }

  async function endOtherSessions() {
    if (!window.confirm(t("settings.confirmEndOtherSessions"))) return;
    setBusy(true);
    setNotice("");
    try {
      const response = await api.post("/auth/sessions/others");
      await reloadPrivacy();
      setNotice(response.data?.message || t("settings.otherSessionsEnded"));
    } catch (err) {
      setNotice(apiErrorMessage(err, t("settings.sessionActionFailed")));
    } finally {
      setBusy(false);
    }
  }

  async function submitAccountRequest(type: "account_deactivation" | "account_deletion") {
    const message = type === "account_deletion" ? t("settings.confirmAccountDeletion") : t("settings.confirmAccountDeactivation");
    if (!window.confirm(message)) return;
    setBusy(true);
    setNotice("");
    try {
      const response = await api.post("/me/support-requests", { type });
      setNotice(response.data?.message || t("settings.accountRequestSubmitted"));
    } catch (err) {
      setNotice(apiErrorMessage(err, t("settings.accountRequestFailed")));
    } finally {
      setBusy(false);
    }
  }

  async function save(patch: Parameters<typeof update>[0]) {
    setNotice("");
    const ok = await update(patch);
    setNotice(ok ? t("settings.saved") : t("settings.saveFailed"));
  }

  async function togglePush(enabled: boolean) {
    setBusy(true);
    setPushMessage("");
    try {
      if (enabled) {
        const result = await subscribePush();
        if (!result.ok) {
          setPushMessage(result.message || t(pushReasonKey(result.reason)));
          return;
        }
      } else {
        await unsubscribePush();
      }
      await save({ notifications: { channels: { push: enabled } } });
      setPushMessage(enabled ? t("settings.pushEnabled") : t("settings.pushDisabled"));
    } finally {
      setBusy(false);
    }
  }

  async function saveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProfileSaving(true);
    setNotice("");
    try {
      await api.patch("/auth/me", profileForm);
      if (avatarFile) {
        const form = new FormData();
        form.append("avatar", avatarFile);
        await api.post("/me/avatar", form);
        setAvatarFile(null);
      }
      await refreshCurrentUser();
      setNotice(t("settings.profileSaved"));
    } catch (err) {
      setNotice(apiErrorMessage(err, t("settings.profileFailed")));
    } finally {
      setProfileSaving(false);
    }
  }

  async function submitSupport(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setNotice("");
    try {
      await api.post("/me/support-requests", { type: "question", subject: supportSubject.trim(), message: supportMessage.trim() });
      setSupportSubject("");
      setSupportMessage("");
      setNotice(t("settings.supportSubmitted"));
    } catch (err) {
      setNotice(apiErrorMessage(err, t("settings.supportFailed")));
    } finally {
      setBusy(false);
    }
  }

  async function exportData() {
    setBusy(true);
    try {
      const response = await api.get("/me/export", { responseType: "blob" });
      const url = URL.createObjectURL(response.data);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "renta-account-data.json";
      anchor.click();
      URL.revokeObjectURL(url);
      setNotice(t("settings.exported"));
    } catch (err) {
      setNotice(apiErrorMessage(err, t("settings.exportFailed")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rset-page">
      <header className="sw-page-header">
        <div><p className="sw-page-header__eyebrow">RENTA / {role.toUpperCase()}</p><h1 className="sw-page-header__title">{t("settings.title")}</h1><p className="sw-page-header__subtitle">{t("settings.description")}</p></div>
        <span className="rset-save-state" aria-live="polite">{saving ? t("common.saving") : ""}</span>
      </header>
      <div className="rset-layout">
        <nav className="rset-nav" aria-label={t("settings.title")}>
          {visibleSections.map((item) => <button type="button" key={item.id} className={`rset-nav-item${current === item.id ? " is-active" : ""}`} aria-current={current === item.id ? "page" : undefined} onClick={() => onSectionChange(item.id)}><Icon name={item.icon as never} size={17} /><span>{t(`settings.section.${item.id}`)}</span></button>)}
        </nav>
        <div className="rset-content">
          <div className="rset-content-head"><div><h2>{t(`settings.section.${selected?.id ?? "account"}`)}</h2><p>{t("settings.sectionHint")}</p></div></div>
          {notice ? <p className="rset-notice" role="status">{notice}</p> : null}
          {error ? <p className="rset-error" role="alert">{error}</p> : null}

          {current === "account" ? <div className="rset-panel">
            <form className="rset-profile-form" onSubmit={(event) => void saveProfile(event)}>
              <h3 className="rset-subtitle">{t("settings.profileInfo")}</h3>
              <p className="rset-hint">{t("settings.profileInfoHint")}</p>
              <div className="rset-profile-avatar">
                {currentUser?.avatarUrl ? <img src={mediaUrl(currentUser.avatarUrl)} alt="Current profile" /> : <span>{(currentUser?.firstName?.[0] ?? "R").toUpperCase()}</span>}
                <label className="sw-field"><span className="sw-field__label">Profile photo</span><input className="sw-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { const file = event.target.files?.[0] ?? null; if (file && file.size > 2 * 1024 * 1024) { setNotice("Profile photos must be 2 MB or smaller."); event.target.value = ""; setAvatarFile(null); return; } setAvatarFile(file); }} /></label>
              </div>
              <div className="rset-profile-grid">
                <label className="sw-field"><span className="sw-field__label">{t("common.firstName")}</span><input className="sw-input" value={profileForm.firstName} maxLength={60} required onChange={(event) => setProfileForm((current) => ({ ...current, firstName: event.target.value }))} /></label>
                <label className="sw-field"><span className="sw-field__label">{t("common.lastName")}</span><input className="sw-input" value={profileForm.lastName} maxLength={60} required onChange={(event) => setProfileForm((current) => ({ ...current, lastName: event.target.value }))} /></label>
                <label className="sw-field"><span className="sw-field__label">{t("common.email")}</span><input className="sw-input" value={currentUser?.email ?? ""} readOnly /></label>
                <label className="sw-field"><span className="sw-field__label">{t("common.phone")}</span><input className="sw-input" value={profileForm.phone} maxLength={13} placeholder="09XXXXXXXXX" required onChange={(event) => setProfileForm((current) => ({ ...current, phone: event.target.value }))} /></label>
              </div>
              <button className="sw-btn sw-btn--primary" type="submit" disabled={profileSaving}>{profileSaving ? t("common.saving") : t("common.saveChanges")}</button>
            </form>
            <Field label={t("settings.password")} hint={t("settings.passwordHint")}><button className="sw-btn sw-btn--secondary" type="button" onClick={() => { window.location.assign("/change-password"); }}>{t("settings.changePassword")}</button></Field>
            <div className="rset-email-change">
              <h3 className="rset-subtitle">{t("settings.changeEmail")}</h3>
              <p className="rset-hint">{t("settings.changeEmailHint", { email: currentUser?.email ?? "" })}</p>
              {!emailCodeSent ? (
                <form className="rset-email-form" onSubmit={(event) => void requestEmailChange(event)}>
                  <label className="sw-field"><span className="sw-field__label">{t("settings.newEmail")}</span><input className="sw-input" type="email" autoComplete="email" value={newEmail} required onChange={(event) => setNewEmail(event.target.value)} /></label>
                  <label className="sw-field"><span className="sw-field__label">{t("settings.currentPassword")}</span><input className="sw-input" type="password" autoComplete="current-password" value={emailPassword} required onChange={(event) => setEmailPassword(event.target.value)} /></label>
                  <button className="sw-btn sw-btn--secondary" type="submit" disabled={emailBusy || !newEmail.trim() || !emailPassword}>{emailBusy ? t("common.working") : t("settings.sendEmailCode")}</button>
                </form>
              ) : (
                <form className="rset-email-form" onSubmit={(event) => void confirmEmailChange(event)}>
                  <p className="rset-hint">{t("settings.enterEmailCode", { email: newEmail })}</p>
                  <label className="sw-field"><span className="sw-field__label">{t("settings.emailVerificationCode")}</span><input className="sw-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" value={emailCode} required onChange={(event) => setEmailCode(event.target.value)} /></label>
                  <div className="rset-inline-actions"><button className="sw-btn sw-btn--primary" type="submit" disabled={emailBusy || emailCode.trim().length !== 6}>{emailBusy ? t("common.working") : t("settings.confirmEmailChange")}</button><button className="sw-btn sw-btn--ghost" type="button" disabled={emailBusy} onClick={() => { setEmailCodeSent(false); setEmailCode(""); }}>{t("common.cancel")}</button></div>
                </form>
              )}
            </div>
            <Field label={t("settings.accountData")} hint={t("settings.accountDataHint")}><button className="sw-btn sw-btn--secondary" type="button" disabled={busy} onClick={() => void exportData()}>{t("settings.exportData")}</button></Field>
          </div> : null}

          {current === "appearance" ? <div className="rset-panel">
            <Field label={t("settings.theme")} hint={t("settings.themeHint")}><Select label={t("settings.theme")} value={prefs.theme} onChange={(value) => void save({ theme: value as typeof prefs.theme })}><option value="system">{t("settings.systemTheme")}</option><option value="light">{t("settings.light")}</option><option value="dark">{t("settings.dark")}</option></Select></Field>
            <div className="rset-preview"><span className="rset-preview-dot" /><span>{t("settings.preview")}</span><strong>{prefs.theme === "dark" ? t("settings.darkAppearance") : prefs.theme === "light" ? t("settings.lightAppearance") : t("settings.systemAppearance")}</strong></div>
          </div> : null}

          {current === "language" ? <div className="rset-panel">
            <Field label={t("settings.displayLanguage")} hint={t("settings.languageHint")}><Select label={t("settings.displayLanguage")} value={prefs.language} onChange={(value) => void save({ language: value as typeof prefs.language })}><option value="en">{t("settings.english")}</option><option value="fil">{t("settings.filipino")}</option></Select></Field>
            <Field label={t("settings.countryRegion")}><Select label={t("settings.countryRegion")} value={prefs.region} onChange={(value) => void save({ region: value })}><option value="PH">{t("settings.philippines")}</option><option value="US">United States</option><option value="CA">Canada</option><option value="GB">United Kingdom</option><option value="AU">Australia</option><option value="SG">Singapore</option><option value="JP">Japan</option></Select></Field>
            <Field label={t("settings.timeZone")}><Select label={t("settings.timeZone")} value={prefs.timeZone} onChange={(value) => void save({ timeZone: value })}><option value="Asia/Manila">{t("settings.phTimeZone")}</option><option value="UTC">UTC</option><option value="Asia/Singapore">Singapore</option><option value="Asia/Tokyo">Japan</option><option value="America/Los_Angeles">Pacific Time</option><option value="America/New_York">Eastern Time</option><option value="Europe/London">London</option></Select></Field>
            <Field label={t("settings.dateFormat")}><Select label={t("settings.dateFormat")} value={prefs.dateFormat} onChange={(value) => void save({ dateFormat: value as typeof prefs.dateFormat })}><option value="medium">Dec 4, 2026</option><option value="long">December 4, 2026</option><option value="dmy">04/12/2026</option><option value="mdy">12/04/2026</option><option value="ymd">2026-12-04</option></Select></Field>
            <Field label={t("settings.timeFormat")}><Select label={t("settings.timeFormat")} value={prefs.timeFormat} onChange={(value) => void save({ timeFormat: value as typeof prefs.timeFormat })}><option value="12h">{t("settings.twelveHour")}</option><option value="24h">{t("settings.twentyFourHour")}</option></Select></Field>
          </div> : null}

          {current === "location" ? <div className="rset-panel">
            <Field label={t("settings.preferredCity")} hint={t("settings.cityHint")}><input className="sw-input" value={prefs.location.preferredCity} readOnly /></Field>
            <Field label={t("settings.defaultBarangay")} hint={t("settings.barangayHint")}><Select label={t("settings.defaultBarangay")} value={prefs.location.defaultBarangay} onChange={(value) => void save({ location: { defaultBarangay: value } })}><option value="">{t("settings.allBarangays")}</option>{barangays.map((barangay) => <option key={barangay} value={barangay}>{barangay}</option>)}</Select></Field>
            <Field label={t("settings.useDeviceLocation")} hint={t("settings.deviceLocationHint")}><Toggle checked={prefs.location.useDeviceLocation} onChange={(value) => void save({ location: { useDeviceLocation: value } })} /></Field>
            <Field label={t("settings.distanceUnits")}><Select label={t("settings.distanceUnits")} value={prefs.location.distanceUnit} onChange={(value) => void save({ location: { distanceUnit: value as typeof prefs.location.distanceUnit } })}><option value="km">{t("settings.kilometers")}</option><option value="mi">{t("settings.miles")}</option></Select></Field>
          </div> : null}

          {current === "notifications" ? <div className="rset-panel">
            <h3 className="rset-subtitle">{t("settings.deliveryChannels")}</h3>
            <Field label={t("settings.inApp")} hint={!platformSettings.notifications.inAppAvailable ? t("settings.channelUnavailable") : undefined}><Toggle checked={prefs.notifications.channels.inApp} disabled={!platformSettings.notifications.inAppAvailable} onChange={(value) => void save({ notifications: { channels: { inApp: value } } })} /></Field>
            <Field label={t("settings.email")} hint={!platformSettings.notifications.emailAvailable ? t("settings.emailUnavailable") : undefined}><Toggle checked={prefs.notifications.channels.email} disabled={!platformSettings.notifications.emailAvailable} onChange={(value) => void save({ notifications: { channels: { email: value } } })} /></Field>
            <Field label={t("settings.push")} hint={platformSettings.notifications.pushAvailable ? t("settings.pushHint") : t("settings.pushUnavailable")}><Toggle checked={prefs.notifications.channels.push} disabled={!platformSettings.notifications.pushAvailable || busy} onChange={(value) => void togglePush(value)} /></Field>
            {pushMessage ? <p className="rset-hint" role="status">{pushMessage}</p> : null}
            <h3 className="rset-subtitle">{t("settings.notificationTypes")}</h3>
            {([
              ["reservationUpdates", t("settings.reservationUpdates")], ["reservationConfirmations", t("settings.reservationConfirmations")], ["reservationCancellations", t("settings.reservationCancellations")], ["listingVerification", t("settings.listingVerification")], ["ownerVerification", t("settings.ownerVerification")], ["messages", t("settings.messages")], ["systemAnnouncements", t("settings.announcements")],
            ] as const).map(([key, label]) => <Field key={key} label={label}><Toggle checked={prefs.notifications.categories[key]} onChange={(value) => void save({ notifications: { categories: { [key]: value } } })} /></Field>)}
            <Field label={t("settings.accountSecurity")} hint={t("settings.securityAlwaysOn")}><Toggle checked disabled onChange={() => undefined} /></Field>
          </div> : null}

          {current === "privacy" ? <div className="rset-panel">
            <div className="rset-security-head"><div><h3 className="rset-subtitle">{t("settings.activeSessions")}</h3><p className="rset-hint">{t("settings.activeSessionsHint")}</p></div><button className="sw-btn sw-btn--secondary" type="button" disabled={busy || privacyLoading || sessions.filter((item) => !item.current).length === 0} onClick={() => void endOtherSessions()}>{t("settings.signOutOtherDevices")}</button></div>
            {privacyLoading ? <p className="rset-hint">{t("common.loading")}</p> : null}
            {privacyError ? <p className="rset-error" role="alert">{privacyError}</p> : null}
            {!privacyLoading && sessions.length === 0 ? <p className="rset-hint">{t("settings.noSessions")}</p> : null}
            {sessions.map((session) => <div className="rset-session" key={session.sid}><div><strong>{session.current ? t("settings.thisDevice") : session.userAgent || t("settings.otherDevice")}</strong><p className="rset-hint">{t("settings.lastActive")}: {formatDateTime(session.lastSeenAt)} · {session.ip || t("settings.unknownIp")}</p></div><div className="rset-inline-actions">{session.current ? <span className="rset-state">{t("settings.currentSession")}</span> : <button className="sw-btn sw-btn--ghost sw-btn--sm" type="button" disabled={busy} onClick={() => void endSession(session.sid)}>{t("settings.signOutDevice")}</button>}</div></div>)}
            <h3 className="rset-subtitle">{t("settings.signInHistory")}</h3>
            {loginEvents.length === 0 && !privacyLoading ? <p className="rset-hint">{t("settings.noSignInHistory")}</p> : null}
            {loginEvents.map((event) => <div className="rset-session" key={event._id}><div><strong>{event.success ? t("settings.signInSuccessful") : t("settings.signInFailed")}</strong><p className="rset-hint">{event.reason.replaceAll("_", " ")} · {event.ip || t("settings.unknownIp")} · {formatDateTime(event.createdAt)}</p></div></div>)}
            <Field label={t("settings.accountDataExport")} hint={t("settings.accountDataExportHint")}><button className="sw-btn sw-btn--secondary" type="button" disabled={busy} onClick={() => void exportData()}>{t("settings.exportData")}</button></Field>
            <Field label={t("settings.terms")}><Link className="rset-link" to="/terms">{t("settings.terms")}</Link></Field>
            <Field label={t("settings.privacyPolicy")}><Link className="rset-link" to="/privacy">{t("settings.privacyPolicy")}</Link></Field>
            <h3 className="rset-subtitle">{t("settings.accountRequests")}</h3>
            <p className="rset-hint">{t("settings.accountRequestsHint")}</p>
            <div className="rset-inline-actions"><button className="sw-btn sw-btn--secondary" type="button" disabled={busy} onClick={() => void submitAccountRequest("account_deactivation")}>{t("settings.requestDeactivation")}</button><button className="sw-btn sw-btn--danger" type="button" disabled={busy} onClick={() => void submitAccountRequest("account_deletion")}>{t("settings.requestDeletion")}</button></div>
          </div> : null}

          {current === "accessibility" ? <div className="rset-panel">
            <Field label={t("settings.textSize")}><Select label={t("settings.textSize")} value={prefs.accessibility.fontSize} onChange={(value) => void save({ accessibility: { fontSize: value as typeof prefs.accessibility.fontSize } })}><option value="small">{t("settings.small")}</option><option value="default">{t("settings.default")}</option><option value="large">{t("settings.large")}</option><option value="xlarge">{t("settings.extraLarge")}</option></Select></Field>
            <Field label={t("settings.displayDensity")}><Select label={t("settings.displayDensity")} value={prefs.accessibility.density} onChange={(value) => void save({ accessibility: { density: value as typeof prefs.accessibility.density } })}><option value="comfortable">{t("settings.comfortable")}</option><option value="compact">{t("settings.compact")}</option></Select></Field>
            <Field label={t("settings.reduceMotion")} hint={t("settings.reduceMotionHint")}><Toggle checked={prefs.accessibility.reducedMotion === "reduce"} onChange={(value) => void save({ accessibility: { reducedMotion: value ? "reduce" : "system" } })} /></Field>
            <Field label={t("settings.keyboardFocus")}><Toggle checked={prefs.accessibility.enhancedFocus} onChange={(value) => void save({ accessibility: { enhancedFocus: value } })} /></Field>
          </div> : null}

          {current === "activity" ? <div className="rset-panel"><p>{t("settings.adminActivity")}</p><button className="sw-btn sw-btn--secondary" type="button" onClick={() => onNavigate?.("audit")}>{t("settings.openAudit")}</button></div> : null}
          {current === "system" || current === "access" ? <div className="rset-panel"><p>{t("settings.superAdminSystem")}</p><button className="sw-btn sw-btn--secondary" type="button" onClick={() => onNavigate?.(current === "system" ? "platform-settings" : "admin-accounts")}>{current === "system" ? t("settings.openPlatform") : t("settings.openAdminManagement")}</button></div> : null}

          {current === "app" ? <div className="rset-panel">
            <Field label={t("settings.installRenta")} hint={t("settings.installHint")}>{install.canInstall ? <button className="sw-btn sw-btn--primary" type="button" onClick={() => void install.promptInstall()}>{t("settings.installApp")}</button> : install.isInstalled ? <span className="rset-state">{t("settings.installed")}</span> : <span className="rset-hint">{install.isIOS ? t("settings.iosInstall") : t("settings.installUnavailable")}</span>}</Field>
            <Field label={t("settings.connection")}><span className="rset-state">{typeof navigator !== "undefined" && navigator.onLine ? t("settings.online") : t("settings.offline")}</span></Field>
            <Field label={t("settings.appVersion")}><span className="rset-state">{typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : t("settings.webVersion")}</span></Field>
            <p className="rset-hint">{t("settings.offlineWarning")}</p>
          </div> : null}

          {current === "help" ? <div className="rset-panel">
            <form onSubmit={(event) => void submitSupport(event)} className="rset-support-form"><h3 className="rset-subtitle">{t("settings.supportTitle")}</h3><label className="rset-label" htmlFor="rset-subject">{t("settings.subject")}</label><input id="rset-subject" className="sw-input" value={supportSubject} onChange={(event) => setSupportSubject(event.target.value)} maxLength={120} required /><label className="rset-label" htmlFor="rset-message">{t("settings.helpMessage")}</label><textarea id="rset-message" className="sw-input" rows={5} value={supportMessage} onChange={(event) => setSupportMessage(event.target.value)} maxLength={4000} required /><button className="sw-btn sw-btn--primary" type="submit" disabled={busy || !supportSubject.trim() || !supportMessage.trim()}>{t("settings.submitRequest")}</button></form>
            <Field label={t("settings.aboutRenta")}><span className="rset-state">{t("settings.aboutDescription")}</span></Field>
          </div> : null}
        </div>
      </div>
    </section>
  );
}
