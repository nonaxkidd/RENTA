export type BadgeTone = "good" | "warn" | "bad" | "neutral" | "info";

/** One wording and tone per reservation queueStatus, used by every role's views. */
export const RESERVATION_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  queued: { label: "Waiting for owner", tone: "warn" },
  payment_pending: { label: "Payment due", tone: "warn" },
  confirmed: { label: "Confirmed", tone: "good" },
  rejected: { label: "Declined", tone: "bad" },
  expired: { label: "Expired", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  conflict: { label: "No longer available", tone: "bad" },
};

/** One wording and tone per Payment.status. */
export const PAYMENT_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  pending: { label: "Awaiting payment", tone: "warn" },
  paid: { label: "Paid", tone: "good" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  needs_refund: { label: "Refund needed", tone: "bad" },
  refunded: { label: "Refunded", tone: "neutral" },
};
