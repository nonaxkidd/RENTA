import { Button } from "./ui/Button";
import { Modal } from "./ui/Modal";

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
  return (
    <Modal open={open} title={title} busy={busy} onClose={onCancel}>
      <h3 id="confirm-title">{title}</h3>
      <p>{message}</p>
      {onNoteChange && (
        <label className="renta-field" htmlFor="confirm-note">
          <span>{noteRequired ? `${noteLabel} (required)` : `${noteLabel} (optional)`}</span>
          <textarea id="confirm-note" rows={3} value={note} onChange={(event) => onNoteChange(event.target.value)} disabled={busy} />
        </label>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
        <Button type="button" tone="ghost" onClick={onCancel} disabled={busy}>Cancel</Button>
        <Button type="button" tone={tone === "danger" ? "danger" : "primary"} onClick={onConfirm} busy={busy} disabled={noteRequired && !note.trim()}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

export default ConfirmDialog;
