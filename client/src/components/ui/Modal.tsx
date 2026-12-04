// Accessible dialog: portal, aria-modal, labelled by its title, Escape and
// backdrop close, focus trap, initial focus ([data-autofocus] or the first
// field) and focus restore. Stacks correctly with ConfirmDialog.
import { useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../../i18n/I18nProvider";
import { Icon } from "../shell/icons";
import { useDialogLayer } from "./useDialogLayer";

export interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
  /** id of an element that labels the dialog instead of the built-in title. */
  labelledBy?: string;
  /** Optional id of an element that describes the dialog. */
  describedBy?: string;
  /** Keep the dialog open on Escape / backdrop click (e.g. while saving). */
  dismissible?: boolean;
  /** Extra class on the dialog box. */
  className?: string;
}

export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  size = "md",
  labelledBy,
  describedBy,
  dismissible = true,
  className,
}: ModalProps) {
  const { t } = useI18n();
  const autoId = useId();
  const titleId = `modal-title-${autoId}`;
  const dialogRef = useRef<HTMLDivElement>(null);
  const backdropPress = useRef(false);

  useDialogLayer({ open, containerRef: dialogRef, onClose, disableEscape: !dismissible });

  if (!open) return null;

  return createPortal(
    <div
      className="sw-modal-overlay"
      role="presentation"
      onMouseDown={(event) => {
        backdropPress.current = event.target === event.currentTarget;
      }}
      onMouseUp={(event) => {
        // Only a press that starts and ends on the backdrop closes (not a text selection drag).
        if (backdropPress.current && event.target === event.currentTarget && dismissible) onClose();
        backdropPress.current = false;
      }}
    >
      <div
        ref={dialogRef}
        className={["sw-modal", `sw-modal--${size}`, className].filter(Boolean).join(" ")}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy ?? titleId}
        aria-describedby={describedBy}
        tabIndex={-1}
      >
        <header className="sw-modal__header">
          <h2 id={titleId} className="sw-modal__title">
            {title}
          </h2>
          <button
            type="button"
            className="sw-modal__close"
            onClick={onClose}
            aria-label={t("common.close")}
            disabled={!dismissible}
            data-skip-initial-focus
          >
            <Icon name="close" size={18} />
          </button>
        </header>
        <div className="sw-modal__body">{children}</div>
        {footer ? <footer className="sw-modal__footer">{footer}</footer> : null}
      </div>
    </div>,
    document.body,
  );
}

export default Modal;
