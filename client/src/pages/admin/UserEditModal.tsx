// Staged account editor (SPEC §1.2 / §13.9): nothing is sent until "Save changes".
// Critical changes (status, password reset, role, require password change) are
// summarized in the teammate's ConfirmDialog first, then ONE PATCH /admin/users/:id
// saves everything.
import { useState } from "react";
import type { FormEvent } from "react";
import api from "../../services/api";
import ConfirmDialog from "../../components/ConfirmDialog";
import Modal from "../../components/ui/Modal";
import { useI18n } from "../../i18n/I18nProvider";
import { apiErrorMessage } from "../../lib/apiError";
import { usePlatform } from "../../lib/platform";
import type { Role } from "../../lib/auth";
import {
  accountStatusKey,
  contactProblemKey,
  isStaffRole,
  roleKey,
  statusActionNeedsReason,
  statusActionsFor,
  type AdminUser,
  type StatusAction,
} from "./adminShared";

export interface UserEditModalProps {
  account: AdminUser;
  actor: { id: string; role: Role };
  onClose(): void;
  onSaved(message: string): void;
  /** Opens Settings → Account (self edits go through the user's own settings). */
  onOpenOwnSettings(): void;
}

interface FormState {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  role: string;
  statusAction: StatusAction | "";
  statusNote: string;
  newPassword: string;
  requirePasswordChange: boolean;
}

interface PendingChange {
  text: string;
  critical: boolean;
}

const MAX_PASSWORD = 72;

export default function UserEditModal({ account, actor, onClose, onSaved, onOpenOwnSettings }: UserEditModalProps) {
  const { t } = useI18n();
  const { settings } = usePlatform();
  const security: { minPasswordLength: number; adminMinPasswordLength?: number } = settings.security;

  const [form, setForm] = useState<FormState>(() => ({
    firstName: account.firstName,
    lastName: account.lastName,
    email: account.email,
    phone: account.phone ?? "",
    role: account.defaultRole,
    statusAction: "",
    statusNote: "",
    newPassword: "",
    requirePasswordChange: false,
  }));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmError, setConfirmError] = useState("");

  const isSelf = account._id === actor.id;
  const protectedReason = isSelf
    ? t("admin.edit.selfNote")
    : actor.role !== "superadmin" && isStaffRole(account.defaultRole)
      ? t("admin.edit.protectedAdmin")
      : account.defaultRole === "superadmin"
        ? t("admin.edit.protectedSuperadmin")
        : null;
  const readOnly = protectedReason !== null;
  const archived = account.status === "archived";
  const lockProfile = readOnly || archived || busy;

  const roleOptions: string[] = actor.role === "superadmin" ? ["tenant", "owner", "admin"] : ["tenant", "owner"];
  if (!roleOptions.includes(account.defaultRole)) roleOptions.unshift(account.defaultRole);
  const statusOptions = statusActionsFor(account.status);
  const nextRoleIsStaff = isStaffRole(form.role);
  const minPassword = nextRoleIsStaff ? (security.adminMinPasswordLength ?? 12) : security.minPasswordLength;
  const alreadyMustChange = Boolean(account.mustChangePassword);
  const forcedByReset = form.newPassword.length > 0;
  const fullName = `${account.firstName} ${account.lastName}`.trim();

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setError("");
  }

  function label(key: string | null, fallback: string): string {
    return key ? t(key) : fallback;
  }

  const roleChanged = form.role !== account.defaultRole;
  const roleTouchesAdmin = roleChanged && (form.role === "admin" || account.defaultRole === "admin");
  const newlyRequiresChange = !alreadyMustChange && (form.requirePasswordChange || forcedByReset);
  const needsPassword = forcedByReset || roleTouchesAdmin || account.defaultRole === "admin";

  function pendingChanges(): PendingChange[] {
    const changes: PendingChange[] = [];
    const first = form.firstName.trim();
    const last = form.lastName.trim();
    if (!archived) {
      if (first !== account.firstName || last !== account.lastName) {
        changes.push({ text: t("admin.edit.change.name", { from: fullName, to: `${first} ${last}` }), critical: false });
      }
      if (form.email.trim().toLowerCase() !== account.email.toLowerCase()) {
        changes.push({ text: t("admin.edit.change.email", { from: account.email, to: form.email.trim() }), critical: false });
      }
      if (form.phone.trim() !== (account.phone ?? "")) {
        changes.push({ text: t("admin.edit.change.phone", { to: form.phone.trim() }), critical: false });
      }
      if (roleChanged) {
        changes.push({
          text: t("admin.edit.change.role", {
            from: label(roleKey(account.defaultRole), account.defaultRole),
            to: label(roleKey(form.role), form.role),
          }),
          critical: true,
        });
      }
      if (forcedByReset) changes.push({ text: t("admin.edit.change.password"), critical: true });
      if (newlyRequiresChange) changes.push({ text: t("admin.edit.change.requireChange"), critical: true });
    }
    if (form.statusAction) {
      changes.push({ text: t(`admin.edit.change.${form.statusAction}`), critical: true });
    }
    return changes;
  }

  async function send(actorPassword?: string) {
    const body: Record<string, unknown> = {
      firstName: archived ? account.firstName : form.firstName.trim(),
      lastName: archived ? account.lastName : form.lastName.trim(),
      email: archived ? account.email : form.email.trim(),
      phone: archived ? (account.phone ?? "") : form.phone.trim(),
    };
    if (!archived && roleChanged) body.role = form.role;
    if (form.statusAction) {
      body.statusAction = form.statusAction;
      if (form.statusNote.trim()) body.statusNote = form.statusNote.trim();
    }
    if (!archived && forcedByReset) body.newPassword = form.newPassword;
    if (!archived && newlyRequiresChange) body.requirePasswordChange = true;
    if (actorPassword) body.actorPassword = actorPassword;

    const response = await api.patch<{ message?: unknown }>(`/admin/users/${account._id}`, body);
    const message = typeof response.data?.message === "string" ? response.data.message : "";
    onSaved(message || t("admin.edit.saved", { name: fullName }));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (readOnly || busy) return;

    if (!archived) {
      if (!form.firstName.trim() || !form.lastName.trim()) {
        setError(t("admin.validation.name"));
        return;
      }
      const problem = contactProblemKey(form.role, form.email, form.phone);
      if (problem) {
        setError(t(problem));
        return;
      }
      if (forcedByReset && (form.newPassword.length < minPassword || form.newPassword.length > MAX_PASSWORD)) {
        setError(t("admin.validation.passwordLength", { min: minPassword, max: MAX_PASSWORD }));
        return;
      }
    }

    const changes = pendingChanges();
    if (changes.length === 0) {
      setError(t("admin.edit.noChanges"));
      return;
    }

    if (changes.some((change) => change.critical) || needsPassword) {
      setConfirmError("");
      setConfirmOpen(true);
      return;
    }

    setBusy(true);
    setError("");
    try {
      await send();
    } catch (err) {
      setError(apiErrorMessage(err, t("admin.edit.saveError")));
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirm(password?: string) {
    if (needsPassword && !password) {
      setConfirmError(t("admin.edit.passwordRequired"));
      return;
    }
    setBusy(true);
    setConfirmError("");
    try {
      await send(needsPassword ? password : undefined);
    } catch (err) {
      setConfirmError(apiErrorMessage(err, t("admin.edit.saveError")));
    } finally {
      setBusy(false);
    }
  }

  const changes = confirmOpen ? pendingChanges() : [];
  const dangerous = form.statusAction === "deactivate" || form.statusAction === "archive" || forcedByReset;
  const formId = `adm-user-form-${account._id}`;

  return (
    <>
      <Modal
        open={!confirmOpen}
        size="lg"
        title={readOnly ? t("admin.edit.viewTitle") : t("admin.edit.title")}
        onClose={() => {
          if (!busy) onClose();
        }}
        footer={
          readOnly ? (
            <>
              {isSelf ? (
                <button type="button" className="sw-btn sw-btn--secondary" onClick={onOpenOwnSettings}>
                  {t("admin.edit.openSettings")}
                </button>
              ) : null}
              <button type="button" className="sw-btn sw-btn--primary" onClick={onClose}>
                {t("common.close")}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="sw-btn sw-btn--secondary" onClick={onClose} disabled={busy}>
                {t("common.cancel")}
              </button>
              <button type="submit" form={formId} className="sw-btn sw-btn--primary" disabled={busy}>
                {busy ? t("common.saving") : t("common.saveChanges")}
              </button>
            </>
          )
        }
      >
        <form id={formId} className="adm-edit" onSubmit={(event) => void handleSubmit(event)} noValidate>
          <p className="adm-meta">
            {t("admin.edit.subtitle", {
              name: fullName,
              role: label(roleKey(account.defaultRole), account.defaultRole),
              status: label(accountStatusKey(account.status), account.status),
            })}
          </p>

          {protectedReason ? (
            <p className="adm-alert adm-alert--info" role="note">
              {protectedReason}
            </p>
          ) : archived ? (
            <p className="adm-alert adm-alert--warning" role="note">
              {t("admin.edit.archivedNote")}
            </p>
          ) : null}

          <fieldset className="adm-fieldset" disabled={lockProfile}>
            <legend className="sw-section-title">{t("admin.edit.profileSection")}</legend>
            <div className="adm-form-grid">
              <div className="sw-field">
                <label className="sw-field__label" htmlFor={`${formId}-first`}>{t("common.firstName")}</label>
                <input
                  id={`${formId}-first`}
                  className="sw-input"
                  value={form.firstName}
                  maxLength={60}
                  autoComplete="off"
                  onChange={(event) => update("firstName", event.target.value)}
                />
              </div>
              <div className="sw-field">
                <label className="sw-field__label" htmlFor={`${formId}-last`}>{t("common.lastName")}</label>
                <input
                  id={`${formId}-last`}
                  className="sw-input"
                  value={form.lastName}
                  maxLength={60}
                  autoComplete="off"
                  onChange={(event) => update("lastName", event.target.value)}
                />
              </div>
              <div className="sw-field">
                <label className="sw-field__label" htmlFor={`${formId}-email`}>{t("common.email")}</label>
                <input
                  id={`${formId}-email`}
                  className="sw-input"
                  type="email"
                  value={form.email}
                  autoComplete="off"
                  onChange={(event) => update("email", event.target.value)}
                />
                {!nextRoleIsStaff ? <p className="sw-field__hint">{t("admin.edit.gmailHint")}</p> : null}
              </div>
              <div className="sw-field">
                <label className="sw-field__label" htmlFor={`${formId}-phone`}>{t("common.phone")}</label>
                <input
                  id={`${formId}-phone`}
                  className="sw-input"
                  inputMode="tel"
                  placeholder="09XXXXXXXXX"
                  value={form.phone}
                  autoComplete="off"
                  onChange={(event) => update("phone", event.target.value)}
                />
              </div>
              <div className="sw-field">
                <label className="sw-field__label" htmlFor={`${formId}-role`}>{t("common.role")}</label>
                <select
                  id={`${formId}-role`}
                  className="sw-select"
                  value={form.role}
                  onChange={(event) => update("role", event.target.value)}
                >
                  {roleOptions.map((option) => (
                    <option key={option} value={option}>
                      {label(roleKey(option), option)}
                    </option>
                  ))}
                </select>
                <p className="sw-field__hint">
                  {actor.role === "superadmin" ? t("admin.edit.roleHintSuper") : t("admin.edit.roleHintAdmin")}
                </p>
              </div>
            </div>
          </fieldset>

          <fieldset className="adm-fieldset" disabled={readOnly || busy}>
            <legend className="sw-section-title">{t("admin.edit.statusSection")}</legend>
            <div className="adm-form-grid">
              <div className="sw-field">
                <label className="sw-field__label" htmlFor={`${formId}-status`}>{t("admin.edit.accountStatus")}</label>
                <select
                  id={`${formId}-status`}
                  className="sw-select"
                  value={form.statusAction}
                  onChange={(event) => {
                    const next = statusOptions.find((option) => option === event.target.value) ?? "";
                    update("statusAction", next);
                  }}
                >
                  <option value="">
                    {t("admin.edit.keepStatus", { status: label(accountStatusKey(account.status), account.status) })}
                  </option>
                  {statusOptions.map((option) => (
                    <option key={option} value={option}>
                      {t(`admin.status.${option}`)}
                    </option>
                  ))}
                </select>
              </div>
              {form.statusAction ? (
                <div className="sw-field adm-span-2">
                  <label className="sw-field__label" htmlFor={`${formId}-reason`}>
                    {statusActionNeedsReason(form.statusAction)
                      ? t("common.requiredSuffix", { label: t("common.reason") })
                      : t("common.optionalSuffix", { label: t("common.reason") })}
                  </label>
                  <textarea
                    id={`${formId}-reason`}
                    className="sw-textarea"
                    rows={2}
                    maxLength={500}
                    value={form.statusNote}
                    onChange={(event) => update("statusNote", event.target.value)}
                  />
                  <p className="sw-field__hint">{t(`admin.edit.statusHint.${form.statusAction}`)}</p>
                </div>
              ) : null}
            </div>
          </fieldset>

          <fieldset className="adm-fieldset" disabled={lockProfile}>
            <legend className="sw-section-title">{t("admin.edit.passwordSection")}</legend>
            <div className="adm-form-grid">
              <div className="sw-field">
                <label className="sw-field__label" htmlFor={`${formId}-password`}>
                  {t("common.optionalSuffix", { label: t("admin.edit.newPassword") })}
                </label>
                <input
                  id={`${formId}-password`}
                  className="sw-input"
                  type="password"
                  autoComplete="new-password"
                  value={form.newPassword}
                  maxLength={MAX_PASSWORD}
                  onChange={(event) => update("newPassword", event.target.value)}
                />
                <p className="sw-field__hint">{t("admin.edit.newPasswordHint", { min: minPassword })}</p>
              </div>
              <div className="sw-field adm-checkbox-field">
                <label className="adm-checkbox">
                  <input
                    type="checkbox"
                    checked={alreadyMustChange || forcedByReset || form.requirePasswordChange}
                    disabled={alreadyMustChange || forcedByReset}
                    onChange={(event) => update("requirePasswordChange", event.target.checked)}
                  />
                  <span>{t("admin.edit.requireChange")}</span>
                </label>
                <p className="sw-field__hint">
                  {alreadyMustChange
                    ? t("admin.edit.requireChangeAlready")
                    : forcedByReset
                      ? t("admin.edit.requireChangeForced")
                      : t("admin.edit.requireChangeHint")}
                </p>
              </div>
            </div>
          </fieldset>

          {!readOnly ? (
            <p className="sw-field__hint">{needsPassword ? t("admin.edit.passwordWillBeAsked") : t("admin.edit.stagedHint")}</p>
          ) : null}

          <div aria-live="assertive">
            {error ? (
              <p className="adm-alert adm-alert--error" role="alert">
                {error}
              </p>
            ) : null}
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={confirmOpen}
        title={t("admin.edit.confirmTitle")}
        message={t("admin.edit.confirmMessage", { name: fullName })}
        description={
          <ul className="adm-change-list">
            {changes.map((change) => (
              <li key={change.text} className={change.critical ? "adm-change-list__critical" : undefined}>
                {change.text}
              </li>
            ))}
          </ul>
        }
        tone={dangerous ? "danger" : "primary"}
        confirmLabel={t("common.saveChanges")}
        cancelLabel={t("admin.edit.backToForm")}
        noteRequired={statusActionNeedsReason(form.statusAction)}
        noteLabel={t("common.reason")}
        note={form.statusNote}
        onNoteChange={form.statusAction ? (value) => update("statusNote", value) : undefined}
        requirePassword={needsPassword}
        passwordLabel={t("admin.edit.yourPassword")}
        busy={busy}
        error={confirmError}
        onCancel={() => {
          if (!busy) setConfirmOpen(false);
        }}
        onConfirm={(password) => void handleConfirm(password)}
      />
    </>
  );
}
