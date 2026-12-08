import "./ui.css";

const TONES: Record<string, string> = {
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

export function Badge({ label }: { label: string }) {
  return <span className={`renta-badge ${TONES[label] ?? ""}`.trim()}>{label}</span>;
}
