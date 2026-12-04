// THE confirmation dialog (SPEC §13 item 6). Teammate props are unchanged;
// optional extras: description, children, requirePassword (+ passwordLabel),
// confirmText (the user must type it), cancelLabel. onConfirm receives the
// typed password when requirePassword is set. Escape / backdrop cancel (not
// while busy), focus is trapped and restored, and it stacks above a Modal.
import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n/I18nProvider";
import { Icon } from "./shell/icons";
import { useDialogLayer } from "./ui/useDialogLayer";
import "./ConfirmDialog.css";

export type ConfirmDialogProps = {
  open: boolean;
  title: string;
  /** Main sentence (teammate prop). Optional when `description` is given. */
  message?: string;
  /** Extra content after the message, e.g. a list of pending changes. */
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "primary";
  noteRequired?: boolean;
  noteLabel?: string;
  note?: string;
  /** Shows the note field when given. */
  onNoteChange?: (value: string) => void;
  /** Ask for the actor's password; it is passed to onConfirm. */
  requirePassword?: boolean;
  passwordLabel?: string;
  /** The user must type this exact text before confirming (e.g. "PROMOTE"). */
  confirmText?: string;
  busy?: boolean;
  error?: string;
  /** Custom content rendered after the built-in fields. */
  children?: ReactNode;
  onConfirm: (password?: string) => void;
  onCancel: () => void;
};

function ConfirmDialog(props: ConfirmDialogProps) {
  if (!props.open) return null;
  // Mounted only while open, so the password and typed text reset every time.
  return <ConfirmDialogContent {...props} />;
}

function ConfirmDialogContent({
  title,
  message,
  description,
  confirmLabel,
  cancelLabel,
  tone = "primary",
  noteRequired = false,
  noteLabel,
  note = "",
  onNoteChange,
  requirePassword = false,
  passwordLabel,
  confirmText,
  busy = false,
  error,
  children,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const { t } = useI18n();
  const autoId = useId();
  const titleId = `confirm-title-${autoId}`;
  const messageId = `confirm-message-${autoId}`;
  const noteId = `confirm-note-${autoId}`;
  const passwordId = `confirm-password-${autoId}`;
  const typedId = `confirm-typed-${autoId}`;
  const typedHintId = `confirm-typed-hint-${autoId}`;
  const errorId = `confirm-error-${autoId}`;
  const dialogRef = useRef<HTMLDivElement>(null);
  const backdropPress = useRef(false);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [typed, setTyped] = useState("");

  const cancel = () => {
    if (!busy) onCancel();
  };

  useDialogLayer({ open: true, containerRef: dialogRef, onClose: cancel, disableEscape: busy });

  const showNote = Boolean(onNoteChange);
  const typedOk = !confirmText || typed.trim() === confirmText;
  const canConfirm =
    !busy &&
    (!noteRequired || note.trim().length > 0) &&
    (!requirePassword || password.length > 0) &&
    typedOk;
  const hasField = showNote || requirePassword || Boolean(confirmText);
  const noteText = noteLabel ?? t("common.reason");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!canConfirm) return;
    if (requirePassword) onConfirm(password);
    else onConfirm();
  };

  return createPortal(
    <div
      className="confirm-overlay"
      role="presentation"
      onMouseDown={(event) => {
        backdropPress.current = event.target === event.currentTarget;
      }}
      onMouseUp={(event) => {
        if (backdropPress.current && event.target === event.currentTarget) cancel();
        backdropPress.current = false;
      }}
    >
      <div
        ref={dialogRef}
        className={tone === "danger" ? "confirm-dialog confirm-dialog--danger" : "confirm-dialog"}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={message ? messageId : undefined}
        aria-busy={busy || undefined}
        tabIndex={-1}
      >
        <form className="confirm-form" onSubmit={submit} noValidate>
          <div className="confirm-head">
            {tone === "danger" ? <Icon name="alert" size={20} className="confirm-icon" /> : null}
            <h3 id={titleId} className="confirm-title">
              {title}
            </h3>
          </div>

          {message ? (
            <p id={messageId} className="confirm-message">
              {message}
            </p>
          ) : null}
          {description ? <div className="confirm-description">{description}</div> : null}

          {showNote && (
            <label className="confirm-note" htmlFor={noteId}>
              {noteRequired ? t("common.requiredSuffix", { label: noteText }) : t("common.optionalSuffix", { label: noteText })}
              <textarea
                id={noteId}
                rows={3}
                value={note}
                onChange={(event) => onNoteChange?.(event.target.value)}
                disabled={busy}
                required={noteRequired}
                maxLength={1000}
                data-autofocus
              />
            </label>
          )}

          {requirePassword && (
            <div className="confirm-field">
              <label className="confirm-label" htmlFor={passwordId}>
                {passwordLabel ?? t("shell.confirm.passwordLabel")}
              </label>
              <div className="confirm-password">
                <input
                  id={passwordId}
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  disabled={busy}
                  required
                  {...(showNote ? {} : { "data-autofocus": true })}
                />
                <button
                  type="button"
                  className="confirm-password-toggle"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? t("shell.hidePassword") : t("shell.showPassword")}
                  aria-pressed={showPassword}
                  aria-controls={passwordId}
                  disabled={busy}
                >
                  <Icon name={showPassword ? "eyeOff" : "eye"} size={18} />
                </button>
              </div>
              <p className="confirm-hint">{t("shell.confirm.passwordHint")}</p>
            </div>
          )}

          {confirmText && (
            <div className="confirm-field">
              <label className="confirm-label" htmlFor={typedId}>
                {t("shell.confirm.typeToConfirm", { text: confirmText })}
              </label>
              <input
                id={typedId}
                type="text"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                disabled={busy}
                aria-describedby={typedHintId}
                aria-invalid={typed.length > 0 && !typedOk ? true : undefined}
                {...(showNote || requirePassword ? {} : { "data-autofocus": true })}
              />
              <p id={typedHintId} className="confirm-hint">
                {t("shell.confirm.typeHint")}
              </p>
            </div>
          )}

          {children ? <div className="confirm-extra">{children}</div> : null}

          {error ? (
            <p id={errorId} className="confirm-error" role="alert">
              {error}
            </p>
          ) : null}

          <div className="confirm-actions">
            <button
              type="button"
              className="confirm-cancel"
              onClick={cancel}
              disabled={busy}
              {...(!hasField && tone === "danger" ? { "data-autofocus": true } : {})}
            >
              {cancelLabel ?? t("common.cancel")}
            </button>
            <button
              type="submit"
              className={tone === "danger" ? "confirm-submit danger" : "confirm-submit"}
              disabled={!canConfirm}
              aria-describedby={error ? errorId : undefined}
              {...(!hasField && tone !== "danger" ? { "data-autofocus": true } : {})}
            >
              {busy ? <span className="confirm-spinner" aria-hidden="true" /> : null}
              {busy ? t("common.working") : confirmLabel ?? t("common.confirm")}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

export default ConfirmDialog;
