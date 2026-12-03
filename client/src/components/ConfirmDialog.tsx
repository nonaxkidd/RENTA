import "./ConfirmDialog.css";

export type ConfirmDialogProps = {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  tone?: "danger" | "primary";
  noteRequired?: boolean;
  noteLabel?: string;
  note?: string;
  onNoteChange?: (value: string) => void;
  busy?: boolean;
  error?: string;
  onConfirm: () => void;
  onCancel: () => void;
};

function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  tone = "primary",
  noteRequired = false,
  noteLabel = "Reason",
  note = "",
  onNoteChange,
  busy = false,
  error,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  if (!open) return null;

  return (
    <div className="confirm-overlay" role="presentation" onClick={() => !busy && onCancel()}>
      <div className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-title" onClick={(event) => event.stopPropagation()}>
        <h3 id="confirm-title">{title}</h3>
        <p>{message}</p>
        {onNoteChange && (
          <label className="confirm-note">
            {noteRequired ? `${noteLabel} (required)` : `${noteLabel} (optional)`}
            <textarea
              rows={3}
              value={note}
              onChange={(event) => onNoteChange(event.target.value)}
              disabled={busy}
            />
          </label>
        )}
        {error && <p className="confirm-error">{error}</p>}
        <div className="confirm-actions">
          <button type="button" className="confirm-cancel" onClick={onCancel} disabled={busy}>Cancel</button>
          <button
            type="button"
            className={tone === "danger" ? "confirm-submit danger" : "confirm-submit"}
            onClick={onConfirm}
            disabled={busy || (noteRequired && !note.trim())}
          >
            {busy ? "Working…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export default ConfirmDialog;