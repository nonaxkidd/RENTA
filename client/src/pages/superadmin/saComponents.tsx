// Shared presentational pieces for the super admin pages and the audit log viewer (owner: C3).
import { useId, useState, type ComponentType, type ReactNode } from "react";
import ConfirmDialog from "../../components/ConfirmDialog";
import { Icon } from "../../components/shell/icons";
import { useI18n } from "../../i18n/I18nProvider";
import type { AccountStatus, AuditSeverity, Role } from "../../types/api";
import { generatePassword } from "./saCommon";
import "./superadmin.css";

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow: string;
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="sw-page-header sa-page-header">
      <div>
        <p className="sw-page-header__eyebrow">{eyebrow}</p>
        <h1 className="sw-page-header__title" tabIndex={-1}>
          {title}
        </h1>
        {subtitle ? <p className="sw-page-header__subtitle">{subtitle}</p> : null}
      </div>
      {actions ? <div className="sw-page-header__actions">{actions}</div> : null}
    </header>
  );
}

const STATUS_TONE: Record<AccountStatus, string> = {
  active: "success",
  pending: "warning",
  suspended: "danger",
  rejected: "danger",
  archived: "neutral",
};

export function StatusBadge({ status }: { status: AccountStatus }) {
  const { t } = useI18n();
  return <span className={`sw-badge sw-badge--${STATUS_TONE[status]}`}>{t(`common.accountStatus.${status}`)}</span>;
}

export function RoleBadge({ role }: { role: Role }) {
  const { t } = useI18n();
  const tone = role === "superadmin" ? "info" : role === "admin" ? "success" : "neutral";
  return (
    <span className={`sw-badge sw-badge--${tone} sa-role-badge`}>
      {role === "superadmin" ? <Icon name="crown" size={12} /> : null}
      {t(`common.role.${role}`)}
    </span>
  );
}

const SEVERITY_TONE: Record<AuditSeverity, string> = { info: "info", warning: "warning", critical: "danger" };

export function SeverityBadge({ severity }: { severity: AuditSeverity }) {
  const { t } = useI18n();
  return <span className={`sw-badge sw-badge--${SEVERITY_TONE[severity]}`}>{t(`audit.severity.${severity}`)}</span>;
}

/** Error card with a retry button (announced to screen readers). */
export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <div className="sa-alert sa-alert--danger" role="alert">
      <Icon name="alert" size={18} />
      <span className="sa-alert__text">{message}</span>
      <button type="button" className="sw-btn sw-btn--secondary sw-btn--sm" onClick={onRetry}>
        {t("common.retry")}
      </button>
    </div>
  );
}

export function LoadingBlock({ rows = 3 }: { rows?: number }) {
  const { t } = useI18n();
  return (
    <div className="sa-loading" role="status" aria-live="polite">
      <span className="sw-visually-hidden">{t("common.loading")}</span>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="sw-skeleton sa-loading__row" aria-hidden="true" />
      ))}
    </div>
  );
}

export function EmptyState({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="sw-empty">
      <p className="sw-empty__title">{title}</p>
      {text ? <p className="sw-empty__text">{text}</p> : null}
      {action ? <div className="sw-empty__action">{action}</div> : null}
    </div>
  );
}

/**
 * Props of the shared components/ConfirmDialog.tsx including the optional additions from C1
 * (SPEC §13 item 6: description, requirePassword, passwordLabel, confirmText, cancelLabel, children,
 * onConfirm(password)).
 */
export interface ConfirmActionProps {
  open: boolean;
  title: string;
  message: string;
  description?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: "primary" | "danger";
  requirePassword?: boolean;
  passwordLabel?: string;
  confirmText?: string;
  noteRequired?: boolean;
  noteLabel?: string;
  note?: string;
  onNoteChange?: (value: string) => void;
  busy?: boolean;
  error?: string;
  onConfirm: (password?: string) => void;
  onCancel: () => void;
  children?: ReactNode;
}

// The cast keeps these pages compiling while C1 adds the optional props to ConfirmDialog in place.
const Dialog = ConfirmDialog as unknown as ComponentType<ConfirmActionProps>;

export function ConfirmAction(props: ConfirmActionProps) {
  return <Dialog {...props} />;
}

/** Password input with show/hide and an optional "Generate" button. */
export function PasswordField({
  label,
  value,
  onChange,
  hint,
  error,
  allowGenerate = false,
  autoComplete = "new-password",
  required = true,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  error?: string;
  allowGenerate?: boolean;
  autoComplete?: string;
  required?: boolean;
}) {
  const { t } = useI18n();
  const id = useId();
  const [visible, setVisible] = useState(false);
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;

  return (
    <div className="sw-field">
      <label className="sw-field__label" htmlFor={id}>
        {label}
      </label>
      <div className="sa-password">
        <input
          id={id}
          className="sw-input"
          type={visible ? "text" : "password"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete={autoComplete}
          required={required}
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={[hintId, errorId].filter(Boolean).join(" ") || undefined}
        />
        <button
          type="button"
          className="sw-btn sw-btn--secondary sa-password__toggle"
          onClick={() => setVisible((current) => !current)}
          aria-pressed={visible}
          aria-label={visible ? t("superadmin.password.hide") : t("superadmin.password.show")}
          aria-controls={id}
        >
          <Icon name={visible ? "eyeOff" : "eye"} size={16} />
        </button>
        {allowGenerate ? (
          <button
            type="button"
            className="sw-btn sw-btn--secondary"
            onClick={() => {
              onChange(generatePassword());
              setVisible(true);
            }}
          >
            <Icon name="key" size={16} />
            {t("superadmin.password.generate")}
          </button>
        ) : null}
      </div>
      {hint ? (
        <p id={hintId} className="sw-field__hint">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="sw-field__error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Labeled text input with hint and inline error. */
export function TextField({
  label,
  value,
  onChange,
  type = "text",
  error,
  hint,
  maxLength,
  autoComplete,
  required = false,
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: "text" | "email" | "tel" | "search";
  error?: string;
  hint?: string;
  maxLength?: number;
  autoComplete?: string;
  required?: boolean;
  inputMode?: "text" | "email" | "tel" | "numeric";
}) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className="sw-field">
      <label className="sw-field__label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="sw-input"
        type={type}
        value={value}
        maxLength={maxLength}
        autoComplete={autoComplete}
        required={required}
        inputMode={inputMode}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hintId, errorId].filter(Boolean).join(" ") || undefined}
      />
      {hint ? (
        <p id={hintId} className="sw-field__hint">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="sw-field__error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
