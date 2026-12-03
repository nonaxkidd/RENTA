import mongoose from "mongoose";
import { Notification, NotificationKind } from "../models/Notification";

export async function notify(
  userId: unknown,
  kind: NotificationKind,
  title: string,
  body: string,
  session?: mongoose.ClientSession
) {
  if (!userId) return;
  try {
    await Notification.create(
      [{
        userId: new mongoose.Types.ObjectId(String(userId)),
        kind,
        title,
        body,
        read: false,
      }],
      session ? { session } : undefined
    );
  } catch (error) {
    console.error("Failed to save notification:", error);
    if (session) throw error;
  }
}
