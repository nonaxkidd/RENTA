import mongoose, { Schema } from "mongoose";

/** Every notification kind. services/preferences.ts maps each one to a preference category. */
export const NOTIFICATION_KINDS = [
  "reservation_requested",
  "reservation_approved",
  "reservation_rejected",
  "reservation_cancelled",
  "payment_confirmed",
  "owner_verified",
  "owner_rejected",
  "owner_revision_requested",
  "listing_approved",
  "listing_disapproved",
  "listing_pending_review",
  "listing_removed",
  "account_security",
  "account_status",
  "system_announcement",
  "support_update",
  "support_new",
] as const;

export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export interface INotification {
  userId: mongoose.Types.ObjectId;
  kind: NotificationKind;
  title: string;
  body: string;
  read: boolean;
  createdAt: Date;
}

const notificationSchema = new Schema<INotification>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    kind: {
      type: String,
      required: true,
      enum: NOTIFICATION_KINDS,
    },
    title: { type: String, required: true },
    body: { type: String, required: true },
    read: { type: Boolean, default: false, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export const Notification = mongoose.model<INotification>("Notification", notificationSchema);
