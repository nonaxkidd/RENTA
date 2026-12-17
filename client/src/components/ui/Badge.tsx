import { PAYMENT_STATUS, RESERVATION_STATUS, type BadgeTone } from "./statusLabels";
import "./ui.css";

const TONES: Record<string, BadgeTone> = {
  Approved: "good",
  Verified: "good",
  Available: "good",
  confirmed: "good",
  paid: "good",
  active: "good",
  "Awaiting approval": "warn",
  "Pending review": "warn",
  pending: "warn",
  queued: "warn",
  payment_pending: "warn",
  Disapproved: "bad",
  Occupied: "bad",
  rejected: "bad",
  cancelled: "bad",
  expired: "bad",
  conflict: "bad",
  suspended: "bad",
};

export function Badge({ label, tone }: { label: string; tone?: BadgeTone }) {
  return <span className={`renta-badge ${tone ?? TONES[label] ?? ""}`.trim()}>{label}</span>;
}

export function StatusBadge({ status, kind }: { status: string; kind: "reservation" | "payment" }) {
  const map = kind === "reservation" ? RESERVATION_STATUS : PAYMENT_STATUS;
  const entry = map[status] ?? { label: status.replaceAll("_", " "), tone: "neutral" as BadgeTone };
  return <Badge label={entry.label} tone={entry.tone} />;
}
