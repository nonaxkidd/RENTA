import mongoose, { Schema } from "mongoose";
import { truncateSetter } from "../utils/strings";

export interface IPushSubscriptionKeys {
  p256dh: string;
  auth: string;
}

export interface IPushSubscription {
  userId: mongoose.Types.ObjectId;
  /** The browser push service URL (https). Unique: one row per browser subscription. */
  endpoint: string;
  keys: IPushSubscriptionKeys;
  userAgent?: string;
  lastUsedAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

const pushSubscriptionSchema = new Schema<IPushSubscription>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    endpoint: { type: String, required: true, unique: true, trim: true, maxlength: 1000 },
    keys: {
      type: new Schema<IPushSubscriptionKeys>(
        {
          p256dh: { type: String, required: true, trim: true, maxlength: 200 },
          auth: { type: String, required: true, trim: true, maxlength: 100 },
        },
        { _id: false }
      ),
      required: true,
    },
    userAgent: { type: String, set: truncateSetter(300) },
    lastUsedAt: { type: Date },
  },
  { timestamps: true }
);

export const PushSubscription = mongoose.model<IPushSubscription>("PushSubscription", pushSubscriptionSchema);
