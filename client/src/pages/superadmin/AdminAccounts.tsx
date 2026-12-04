// Admin accounts (SPEC §1.1 / §4.4): list admins + super admins, create staff accounts, manage admin
// accounts. Other super admins are protected (only they can change their own account).
import { useMemo, useState, type FormEvent } from "react";
import { Icon } from "../../components/shell/icons";
import Modal from "../../components/ui/Modal";
import { useToast } from "../../components/ui/Toast";
import { useI18n } from "../../i18n/I18nProvider";
import { apiErrorMessage } from "../../lib/apiError";
import { ADMIN_PERMISSIONS, type AdminPermission } from "../../lib/auth";
import api from "../../services/api";
import type { AccountStatus, AdminAccountInfo, AdminAccountsResponse } from "../../types/api";
import {
  EMAIL_FORMAT,
  MAX_PASSWORD_LENGTH,
  PH_MOBILE,
  asRole,
  asStatus,
  bool,
  fullName,
  isRecord,
  list,
  num,
  optStr,
  str,
  strings,
  useResource,
} from "./saCommon";
import {
  ConfirmAction,
  EmptyState,
  LoadError,
  LoadingBlock,
  PageHeader,
  PasswordField,
  RoleBadge,
  StatusBadge,
  TextField,
} from "./saComponents";

type StatusAction = "deactivate" | "reactivate" | "archive" | "restore";
type RoleFilter = "all" | "admin" | "superadmin";
type StatusFilter = "all" | "active" | "suspended" | "archived";

type Dialog =
  | { kind: "create" }
  | { kind: "manage"; account: AdminAccountInfo }
  | { kind: "edit"; account: AdminAccountInfo }
  | { kind: "status"; account: AdminAccountInfo; action: StatusAction }
  | { kind: "forceLogout"; account: AdminAccountInfo }
  | { kind: "requireChange"; account: AdminAccountInfo }
  | { kind: "resetPassword"; account: AdminAccountInfo }
;

const DEFAULT_ADMIN_MIN_PASSWORD = 12;
const NAME_MAX = 60;

function normalizePermissions(value: unknown): AdminPermission[] {
  return strings(value).filter((item): item is AdminPermission => (ADMIN_PERMISSIONS as readonly string[]).includes(item));
}

function normalizeAccounts(raw: unknown): AdminAccountsResponse {
  const source = isRecord(raw) ? raw : {};
  const accounts: AdminAccountInfo[] = list(source.accounts)
    .filter(isRecord)
    .map((item) => {
      const role = asRole(item.role) === "superadmin" ? ("superadmin" as const) : ("admin" as const);
      return {
        _id: str(item._id) || str(item.id),
        firstName: str(item.firstName),
        lastName: str(item.lastName),
        email: str(item.email),
        phone: optStr(item.phone),
        role,
        status: asStatus(item.status),
        createdAt: str(item.createdAt),
        lastLoginAt: optStr(item.lastLoginAt),
        lastActiveAt: optStr(item.lastActiveAt),
        mustChangePassword: bool(item.mustChangePassword),
        permissions: role === "superadmin" ? [...ADMIN_PERMISSIONS] : normalizePermissions(item.permissions),
        activeSessions: num(item.activeSessions),
        failedLogins24h: num(item.failedLogins24h),
        actions30d: num(item.actions30d),
        isSelf: bool(item.isSelf),
        protected: bool(item.protected),
      };
    });
  const activeSuperAdmins = accounts.filter((a) => a.role === "superadmin" && a.status === "active").length;
  return {
    accounts,
    maxSuperAdmins: num(source.maxSuperAdmins, 1) || 1,
    activeSuperAdmins: num(source.activeSuperAdmins, activeSuperAdmins),
  };
}

function normalizeAdminMinPassword(raw: unknown): number {
  const settings = isRecord(raw) && isRecord(raw.settings) ? raw.settings : {};
  const security = isRecord(settings.security) ? settings.security : {};
  return num(security.adminMinPasswordLength, DEFAULT_ADMIN_MIN_PASSWORD) || DEFAULT_ADMIN_MIN_PASSWORD;
}

interface ProfileDraft {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
}

type Translate = (key: string, vars?: Record<string, string | number>) => string;

function validateProfile(draft: ProfileDraft, t: Translate): Partial<Record<keyof ProfileDraft, string>> {
  const errors: Partial<Record<keyof ProfileDraft, string>> = {};
  if (!draft.firstName.trim()) errors.firstName = t("common.fieldRequired");
  else if (draft.firstName.trim().length > NAME_MAX) errors.firstName = t("superadmin.error.nameTooLong", { max: NAME_MAX });
  if (!draft.lastName.trim()) errors.lastName = t("common.fieldRequired");
  else if (draft.lastName.trim().length > NAME_MAX) errors.lastName = t("superadmin.error.nameTooLong", { max: NAME_MAX });
  if (!EMAIL_FORMAT.test(draft.email.trim())) errors.email = t("superadmin.error.email");
  if (!PH_MOBILE.test(draft.phone.trim())) errors.phone = t("superadmin.error.phone");
  return errors;
}

function passwordError(password: string, min: number, t: Translate): string | undefined {
  if (password.length < min) return t("superadmin.error.passwordShort", { min });
  if (password.length > MAX_PASSWORD_LENGTH) return t("superadmin.error.passwordLong", { max: MAX_PASSWORD_LENGTH });
  return undefined;
}

function PermissionChecklist({
  value,
  onChange,
  legend,
}: {
  value: AdminPermission[];
  onChange: (next: AdminPermission[]) => void;
  legend: string;
}) {
  const { t } = useI18n();
  return (
    <fieldset className="sa-fieldset">
      <legend className="sw-field__label">{legend}</legend>
      <div className="sa-checklist">
        {ADMIN_PERMISSIONS.map((permission) => {
          const checked = value.includes(permission);
          return (
            <label key={permission} className="sa-check">
              <input
                type="checkbox"
                checked={checked}
                onChange={() =>
                  onChange(checked ? value.filter((p) => p !== permission) : [...value, permission])
                }
              />
              <span>
                <span className="sa-check__label">{t(`superadmin.permission.${permission}`)}</span>
                <span className="sa-meta">{t(`superadmin.permission.${permission}.help`)}</span>
              </span>
            </label>
          );
        })}
      </div>
      {value.length === 0 ? <p className="sw-field__hint">{t("superadmin.accounts.noPermissionsHint")}</p> : null}
    </fieldset>
  );
}

/* ------------------------------------------------------------------ Create */

function CreateAccountModal({
  minPassword,
  onClose,
  onCreated,
}: {
  minPassword: number;
  onClose: () => void;
  onCreated: () => void;
}) {
  const { t } = useI18n();
  const [profile, setProfile] = useState<ProfileDraft>({ firstName: "", lastName: "", email: "", phone: "" });
  const role = "admin" as const;
  const [password, setPassword] = useState("");
  const [permissions, setPermissions] = useState<AdminPermission[]>([...ADMIN_PERMISSIONS]);
  const [requireChange, setRequireChange] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const setField = (key: keyof ProfileDraft) => (value: string) => setProfile((p) => ({ ...p, [key]: value }));

  function submit(event: FormEvent) {
    event.preventDefault();
    const next: Record<string, string> = { ...validateProfile(profile, t) };
    const pwError = passwordError(password, minPassword, t);
    if (pwError) next.password = pwError;
    setErrors(next);
    if (Object.keys(next).length === 0) {
      setError("");
      setConfirming(true);
    }
  }

  async function create(actorPassword?: string) {
    setBusy(true);
    setError("");
    try {
      await api.post("/superadmin/admins", {
        firstName: profile.firstName.trim(),
        lastName: profile.lastName.trim(),
        email: profile.email.trim().toLowerCase(),
        phone: profile.phone.trim(),
        role,
        password,
        ...(role === "admin" ? { permissions } : {}),
        requirePasswordChange: requireChange,
        actorPassword: actorPassword ?? "",
      });
      onCreated();
    } catch (err) {
      setError(apiErrorMessage(err, t("superadmin.accounts.createFailed")));
    } finally {
      setBusy(false);
    }
  }

  const name = fullName(profile.firstName.trim(), profile.lastName.trim());

  return (
    <>
      <Modal
        open={!confirming}
        title={t("superadmin.accounts.createTitle")}
        onClose={onClose}
        size="lg"
        footer={
          <>
            <button type="button" className="sw-btn sw-btn--secondary" onClick={onClose}>
              {t("common.cancel")}
            </button>
            <button type="submit" form="sa-create-form" className="sw-btn sw-btn--primary">
              {t("superadmin.accounts.createSubmit")}
            </button>
          </>
        }
      >
        <form id="sa-create-form" className="sa-form" onSubmit={submit} noValidate>
          <div className="sa-form__grid">
            <TextField label={t("common.firstName")} value={profile.firstName} onChange={setField("firstName")} error={errors.firstName} maxLength={NAME_MAX} autoComplete="off" required />
            <TextField label={t("common.lastName")} value={profile.lastName} onChange={setField("lastName")} error={errors.lastName} maxLength={NAME_MAX} autoComplete="off" required />
            <TextField label={t("common.email")} type="email" value={profile.email} onChange={setField("email")} error={errors.email} autoComplete="off" inputMode="email" required />
            <TextField label={t("common.phone")} type="tel" value={profile.phone} onChange={setField("phone")} error={errors.phone} hint={t("superadmin.phoneHint")} autoComplete="off" inputMode="tel" required />
          </div>

          <div className="sa-fieldset">
            <p className="sw-field__label">{t("common.role.admin")}</p>
            <p className="sa-meta">The Super Admin creates and manages administrator accounts. The root Super Admin account is provisioned separately and cannot be created from this screen.</p>
          </div>

          <PasswordField
            label={t("superadmin.accounts.tempPassword")}
            value={password}
            onChange={setPassword}
            hint={t("superadmin.passwordHint", { min: minPassword })}
            error={errors.password}
            allowGenerate
          />

          <PermissionChecklist value={permissions} onChange={setPermissions} legend={t("superadmin.accounts.permissions")} />

          <label className="sa-check">
            <input type="checkbox" checked={requireChange} onChange={(event) => setRequireChange(event.target.checked)} />
            <span>
              <span className="sa-check__label">{t("superadmin.accounts.requireChangeFirst")}</span>
              <span className="sa-meta">{t("superadmin.accounts.requireChangeFirstHelp")}</span>
            </span>
          </label>
        </form>
      </Modal>

      <ConfirmAction
        open={confirming}
        title={t("superadmin.accounts.createConfirmTitle")}
        message={t("superadmin.accounts.createConfirmMessage", {
          name,
          email: profile.email.trim(),
          role: t(`common.role.${role}`),
        })}
        confirmLabel={t("superadmin.accounts.createSubmit")}
        tone="primary"
        requirePassword
        passwordLabel={t("superadmin.yourPassword")}
        busy={busy}
        error={error || undefined}
        onConfirm={(actorPassword) => void create(actorPassword)}
        onCancel={() => {
          if (!busy) setConfirming(false);
        }}
      />
    </>
  );
}

/* -------------------------------------------------------------------- Edit */

function EditAccountModal({
  account,
  onClose,
  onSaved,
}: {
  account: AdminAccountInfo;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const [profile, setProfile] = useState<ProfileDraft>({
    firstName: account.firstName,
    lastName: account.lastName,
    email: account.email,
    phone: account.phone ?? "",
  });
  const [permissions, setPermissions] = useState<AdminPermission[]>(account.permissions);
  const [errors, setErrors] = useState<Partial<Record<keyof ProfileDraft, string>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const setField = (key: keyof ProfileDraft) => (value: string) => setProfile((p) => ({ ...p, [key]: value }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const next = validateProfile(profile, t);
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setBusy(true);
    setError("");
    try {
      await api.patch(`/superadmin/admins/${account._id}`, {
        firstName: profile.firstName.trim(),
        lastName: profile.lastName.trim(),
        email: profile.email.trim().toLowerCase(),
        phone: profile.phone.trim(),
        permissions,
      });
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, t("common.notSaved")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      title={t("superadmin.accounts.editTitle", { name: fullName(account.firstName, account.lastName) || account.email })}
      onClose={() => {
        if (!busy) onClose();
      }}
      size="lg"
      footer={
        <>
          <button type="button" className="sw-btn sw-btn--secondary" onClick={onClose} disabled={busy}>
            {t("common.cancel")}
          </button>
          <button type="submit" form="sa-edit-form" className="sw-btn sw-btn--primary" disabled={busy}>
            {busy ? t("common.saving") : t("common.saveChanges")}
          </button>
        </>
      }
    >
      <form id="sa-edit-form" className="sa-form" onSubmit={(event) => void submit(event)} noValidate>
        <div className="sa-form__grid">
          <TextField label={t("common.firstName")} value={profile.firstName} onChange={setField("firstName")} error={errors.firstName} maxLength={NAME_MAX} required />
          <TextField label={t("common.lastName")} value={profile.lastName} onChange={setField("lastName")} error={errors.lastName} maxLength={NAME_MAX} required />
          <TextField label={t("common.email")} type="email" value={profile.email} onChange={setField("email")} error={errors.email} inputMode="email" required />
          <TextField label={t("common.phone")} type="tel" value={profile.phone} onChange={setField("phone")} error={errors.phone} hint={t("superadmin.phoneHint")} inputMode="tel" required />
        </div>
        <PermissionChecklist value={permissions} onChange={setPermissions} legend={t("superadmin.accounts.permissions")} />
        {error ? (
          <p className="sw-field__error" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}

/* ---------------------------------------------------------- Reset password */

function ResetPasswordModal({
  account,
  minPassword,
  onClose,
  onDone,
}: {
  account: AdminAccountInfo;
  minPassword: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const [newPassword, setNewPassword] = useState("");
  const [actorPassword, setActorPassword] = useState("");
  const [errors, setErrors] = useState<{ newPassword?: string; actorPassword?: string }>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    const next: { newPassword?: string; actorPassword?: string } = {};
    const pwError = passwordError(newPassword, minPassword, t);
    if (pwError) next.newPassword = pwError;
    if (!actorPassword) next.actorPassword = t("superadmin.error.actorPassword");
    setErrors(next);
    if (next.newPassword || next.actorPassword) return;
    setBusy(true);
    setError("");
    try {
      await api.post(`/superadmin/admins/${account._id}/reset-password`, { newPassword, actorPassword });
      onDone();
    } catch (err) {
      setError(apiErrorMessage(err, t("superadmin.accounts.actionFailed")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      title={t("superadmin.accounts.resetTitle", { name: fullName(account.firstName, account.lastName) || account.email })}
      onClose={() => {
        if (!busy) onClose();
      }}
      size="sm"
      footer={
        <>
          <button type="button" className="sw-btn sw-btn--secondary" onClick={onClose} disabled={busy}>
            {t("common.cancel")}
          </button>
          <button type="submit" form="sa-reset-form" className="sw-btn sw-btn--danger" disabled={busy}>
            {busy ? t("common.working") : t("superadmin.accounts.resetSubmit")}
          </button>
        </>
      }
    >
      <form id="sa-reset-form" className="sa-form" onSubmit={(event) => void submit(event)} noValidate>
        <p className="sa-meta">{t("superadmin.accounts.resetHelp")}</p>
        <PasswordField
          label={t("superadmin.accounts.newPassword")}
          value={newPassword}
          onChange={setNewPassword}
          hint={t("superadmin.passwordHint", { min: minPassword })}
          error={errors.newPassword}
          allowGenerate
        />
        <PasswordField
          label={t("superadmin.yourPassword")}
          value={actorPassword}
          onChange={setActorPassword}
          error={errors.actorPassword}
          autoComplete="current-password"
        />
        {error ? (
          <p className="sw-field__error" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ Manage */

function ManageModal({
  account,
  onClose,
  onChoose,
}: {
  account: AdminAccountInfo;
  onClose: () => void;
  onChoose: (dialog: Dialog) => void;
}) {
  const { t } = useI18n();
  const archived = account.status === "archived";
  const suspended = account.status === "suspended";

  const item = (label: string, help: string, dialog: Dialog, opts?: { danger?: boolean; disabledReason?: string }) => (
    <li className="sa-manage__item">
      <div>
        <p className="sa-check__label">{label}</p>
        <p className="sa-meta">{opts?.disabledReason ?? help}</p>
      </div>
      <button
        type="button"
        className={`sw-btn sw-btn--sm ${opts?.danger ? "sw-btn--danger" : "sw-btn--secondary"}`}
        disabled={Boolean(opts?.disabledReason)}
        onClick={() => onChoose(dialog)}
      >
        {label}
      </button>
    </li>
  );

  return (
    <Modal
      open
      title={t("superadmin.accounts.manageTitle", { name: fullName(account.firstName, account.lastName) || account.email })}
      onClose={onClose}
      size="md"
    >
      <div className="sa-manage__summary">
        <RoleBadge role={account.role} />
        <StatusBadge status={account.status} />
        <span className="sa-meta">{account.email}</span>
      </div>
      <ul className="sa-manage">
        {archived ? (
          item(t("superadmin.action.restore"), t("superadmin.action.restoreHelp"), { kind: "status", account, action: "restore" })
        ) : (
          <>
            {item(t("superadmin.action.edit"), t("superadmin.action.editHelp"), { kind: "edit", account })}
            {suspended
              ? item(t("common.reactivate"), t("superadmin.action.reactivateHelp"), { kind: "status", account, action: "reactivate" })
              : item(t("common.deactivate"), t("superadmin.action.deactivateHelp"), { kind: "status", account, action: "deactivate" }, { danger: true })}
            {item(t("superadmin.action.archive"), t("superadmin.action.archiveHelp"), { kind: "status", account, action: "archive" }, { danger: true })}
            {!suspended
              ? item(t("superadmin.action.forceLogout"), t("superadmin.action.forceLogoutHelp"), { kind: "forceLogout", account })
              : null}
            {!suspended
              ? item(t("superadmin.action.requireChange"), t("superadmin.action.requireChangeHelp"), { kind: "requireChange", account })
              : null}
            {item(t("superadmin.action.resetPassword"), t("superadmin.action.resetPasswordHelp"), { kind: "resetPassword", account })}

          </>
        )}
      </ul>
    </Modal>
  );
}

/* -------------------------------------------------------------------- Page */

export default function AdminAccounts() {
  const { t, formatDateTime, formatNumber } = useI18n();
  const toast = useToast();
  const accountsResource = useResource("/superadmin/admins", normalizeAccounts);
  const minPasswordResource = useResource("/superadmin/settings", normalizeAdminMinPassword);
  const minPassword = minPasswordResource.data ?? DEFAULT_ADMIN_MIN_PASSWORD;

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const data = accountsResource.data;
  const accounts = useMemo(() => data?.accounts ?? [], [data]);

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    return accounts.filter((account) => {
      if (roleFilter !== "all" && account.role !== roleFilter) return false;
      if (statusFilter !== "all" && account.status !== statusFilter) return false;
      if (!query) return true;
      return `${fullName(account.firstName, account.lastName)} ${account.email}`.toLowerCase().includes(query);
    });
  }, [accounts, search, roleFilter, statusFilter]);

  function openDialog(next: Dialog | null) {
    setDialog(next);
    setNote("");
    setError("");
  }

  function closeDialog() {
    if (!busy) openDialog(null);
  }

  async function run(request: () => Promise<unknown>, success: string, after?: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await request();
      toast.show(success, "success");
      setDialog(null);
      setNote("");
      if (after) await after();
      else accountsResource.reload();
    } catch (err) {
      setError(apiErrorMessage(err, t("superadmin.accounts.actionFailed")));
    } finally {
      setBusy(false);
    }
  }

  function permissionSummary(account: AdminAccountInfo): string {
    if (account.role === "superadmin") return t("superadmin.accounts.allPermissionsSuper");
    if (account.permissions.length === ADMIN_PERMISSIONS.length) return t("superadmin.accounts.allPermissions");
    if (account.permissions.length === 0) return t("superadmin.accounts.noPermissions");
    return t("superadmin.accounts.somePermissions", { count: account.permissions.length, total: ADMIN_PERMISSIONS.length });
  }

  const target = dialog && "account" in dialog ? dialog.account : null;
  const targetName = target ? fullName(target.firstName, target.lastName) || target.email : "";
  const statusAction = dialog?.kind === "status" ? dialog.action : null;
  const noteRequired = statusAction === "deactivate" || statusAction === "archive";

  return (
    <div className="sa-page">
      <PageHeader
        eyebrow={t("superadmin.eyebrow")}
        title={t("superadmin.accounts.title")}
        subtitle={t("superadmin.accounts.subtitle")}
        actions={
          <button type="button" className="sw-btn sw-btn--primary" onClick={() => openDialog({ kind: "create" })} disabled={!data}>
            <Icon name="plus" size={16} />
            {t("superadmin.accounts.create")}
          </button>
        }
      />

      <div className="sw-toolbar sa-toolbar" role="search">
        <div className="sw-field sa-toolbar__search">
          <label className="sw-visually-hidden" htmlFor="sa-accounts-search">
            {t("superadmin.accounts.searchLabel")}
          </label>
          <input
            id="sa-accounts-search"
            className="sw-input"
            type="search"
            placeholder={t("superadmin.accounts.searchLabel")}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <div className="sw-field">
          <label className="sw-visually-hidden" htmlFor="sa-accounts-role">
            {t("common.role")}
          </label>
          <select id="sa-accounts-role" className="sw-select" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value as RoleFilter)}>
            <option value="all">{t("superadmin.filter.allRoles")}</option>
            <option value="admin">{t("common.role.admin")}</option>
            <option value="superadmin">{t("common.role.superadmin")}</option>
          </select>
        </div>
        <div className="sw-field">
          <label className="sw-visually-hidden" htmlFor="sa-accounts-status">
            {t("common.status")}
          </label>
          <select id="sa-accounts-status" className="sw-select" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}>
            <option value="all">{t("superadmin.filter.allStatuses")}</option>
            {(["active", "suspended", "archived"] as const).map((status) => (
              <option key={status} value={status}>
                {t(`common.accountStatus.${status}`)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {accountsResource.error ? <LoadError message={accountsResource.error} onRetry={accountsResource.reload} /> : null}
      {!data && accountsResource.loading ? <LoadingBlock rows={4} /> : null}

      {data ? (
        visible.length === 0 ? (
          <EmptyState title={t("common.noResults")} />
        ) : (
          <div className="sw-table-wrap">
            <table className="sw-table sa-accounts-table">
              <caption className="sw-visually-hidden">{t("superadmin.accounts.title")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("common.name")}</th>
                  <th scope="col">{t("common.role")}</th>
                  <th scope="col">{t("common.status")}</th>
                  <th scope="col">{t("superadmin.lastSignIn")}</th>
                  <th scope="col" className="sa-num">{t("superadmin.activeSessions")}</th>
                  <th scope="col" className="sa-num">{t("superadmin.failedLogins24h")}</th>
                  <th scope="col">{t("superadmin.accounts.permissions")}</th>
                  <th scope="col">{t("common.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((account) => (
                  <tr key={account._id}>
                    <td>
                      <span className="sa-cell-title">
                        {fullName(account.firstName, account.lastName) || account.email}
                        {account.isSelf ? <span className="sw-badge sw-badge--success">{t("superadmin.you")}</span> : null}
                        {account.protected ? (
                          <span className="sw-badge sw-badge--neutral">
                            <Icon name="lock" size={12} />
                            {t("superadmin.protected")}
                          </span>
                        ) : null}
                      </span>
                      <span className="sa-meta">{account.email}</span>
                      {account.mustChangePassword ? <span className="sa-meta sa-warn-text">{t("superadmin.accounts.mustChange")}</span> : null}
                    </td>
                    <td>
                      <RoleBadge role={account.role} />
                    </td>
                    <td>
                      <StatusBadge status={account.status as AccountStatus} />
                    </td>
                    <td>{account.lastLoginAt ? formatDateTime(account.lastLoginAt) : t("common.never")}</td>
                    <td className="sa-num">{formatNumber(account.activeSessions)}</td>
                    <td className={`sa-num${account.failedLogins24h > 0 ? " sa-danger-text" : ""}`}>{formatNumber(account.failedLogins24h)}</td>
                    <td>
                      <span
                        className="sa-meta"
                        title={account.permissions.map((p) => t(`superadmin.permission.${p}`)).join(", ") || undefined}
                      >
                        {permissionSummary(account)}
                      </span>
                    </td>
                    <td>
                      {account.isSelf ? (
                        <span className="sa-meta">Root Super Admin account. Manage your own profile in Settings.</span>
                      ) : account.role === "superadmin" || account.protected ? (
                        <span className="sa-meta">{t("superadmin.accounts.protectedNote")}</span>
                      ) : (
                        <button type="button" className="sw-btn sw-btn--secondary sw-btn--sm" onClick={() => openDialog({ kind: "manage", account })}>
                          <Icon name="sliders" size={16} />
                          {t("common.manage")}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : null}

      {dialog?.kind === "create" ? (
        <CreateAccountModal
          minPassword={minPassword}
          onClose={() => openDialog(null)}
          onCreated={() => {
            toast.show(t("superadmin.accounts.created"), "success");
            openDialog(null);
            accountsResource.reload();
          }}
        />
      ) : null}

      {dialog?.kind === "manage" ? (
        <ManageModal account={dialog.account} onClose={() => openDialog(null)} onChoose={openDialog} />
      ) : null}

      {dialog?.kind === "edit" ? (
        <EditAccountModal
          account={dialog.account}
          onClose={() => openDialog(null)}
          onSaved={() => {
            toast.show(t("common.saved"), "success");
            openDialog(null);
            accountsResource.reload();
          }}
        />
      ) : null}

      {dialog?.kind === "resetPassword" ? (
        <ResetPasswordModal
          account={dialog.account}
          minPassword={minPassword}
          onClose={() => openDialog(null)}
          onDone={() => {
            toast.show(t("superadmin.accounts.resetDone"), "success");
            openDialog(null);
            accountsResource.reload();
          }}
        />
      ) : null}

      {dialog?.kind === "status" && target && statusAction ? (
        <ConfirmAction
          open
          title={t(`superadmin.confirm.${statusAction}.title`, { name: targetName })}
          message={t(`superadmin.confirm.${statusAction}.message`)}
          confirmLabel={t(`superadmin.confirm.${statusAction}.confirm`)}
          tone={noteRequired ? "danger" : "primary"}
          noteRequired={noteRequired}
          noteLabel={t("common.reason")}
          note={note}
          onNoteChange={setNote}
          requirePassword
          passwordLabel={t("superadmin.yourPassword")}
          busy={busy}
          error={error || undefined}
          onCancel={closeDialog}
          onConfirm={(actorPassword) =>
            void run(
              () =>
                api.patch(`/superadmin/admins/${target._id}/status`, {
                  action: statusAction,
                  note: note.trim(),
                  actorPassword: actorPassword ?? "",
                }),
              t(`superadmin.done.${statusAction}`),
            )
          }
        />
      ) : null}

      {dialog?.kind === "forceLogout" && target ? (
        <ConfirmAction
          open
          title={t("superadmin.confirm.forceLogout.title", { name: targetName })}
          message={t("superadmin.confirm.forceLogout.message")}
          confirmLabel={t("superadmin.action.forceLogout")}
          tone="danger"
          noteLabel={t("common.note")}
          note={note}
          onNoteChange={setNote}
          busy={busy}
          error={error || undefined}
          onCancel={closeDialog}
          onConfirm={() =>
            void run(
              () => api.post(`/superadmin/admins/${target._id}/force-logout`, note.trim() ? { note: note.trim() } : {}),
              t("superadmin.done.forceLogout"),
            )
          }
        />
      ) : null}

      {dialog?.kind === "requireChange" && target ? (
        <ConfirmAction
          open
          title={t("superadmin.confirm.requireChange.title", { name: targetName })}
          message={t("superadmin.confirm.requireChange.message")}
          confirmLabel={t("superadmin.action.requireChange")}
          noteLabel={t("common.note")}
          note={note}
          onNoteChange={setNote}
          busy={busy}
          error={error || undefined}
          onCancel={closeDialog}
          onConfirm={() =>
            void run(
              () => api.post(`/superadmin/admins/${target._id}/require-password-change`, note.trim() ? { note: note.trim() } : {}),
              t("superadmin.done.requireChange"),
            )
          }
        />
      ) : null}

    </div>
  );
}
