import { Button } from "./Button";
import "./ui.css";

export function StateBlock({
  loading = false,
  error = "",
  empty = false,
  emptyTitle = "Nothing here yet",
  emptyText = "",
  onRetry,
}: {
  loading?: boolean;
  error?: string;
  empty?: boolean;
  emptyTitle?: string;
  emptyText?: string;
  onRetry?: () => void;
}) {
  if (loading) {
    return (
      <div className="renta-state" aria-busy="true">
        <div className="renta-skeleton" />
        <div className="renta-skeleton" />
      </div>
    );
  }
  if (error) {
    return (
      <div className="renta-state" role="alert">
        <p>{error}</p>
        {onRetry && <Button type="button" tone="secondary" onClick={onRetry}>Retry</Button>}
      </div>
    );
  }
  if (empty) {
    return (
      <div className="renta-state">
        <p>{emptyTitle}</p>
        {emptyText && <p>{emptyText}</p>}
      </div>
    );
  }
  return null;
}
