import mongoose from "mongoose";
import { Notification, NotificationKind } from "../models/Notification";
import { User } from "../models/User";
import { getPreferences, categoryForKind, isEssentialKind } from "./preferences";
import { isMailConfigured, sendGmail } from "./mailer";
import { isPushConfigured, sendPushToUser } from "./webPush";
import { getPlatformSettings } from "./platformSettings";

export async function notify(
  userId: unknown,
  kind: NotificationKind,
  title: string,
  body: string,
  session?: mongoose.ClientSession
) {
  if (!userId || !mongoose.isValidObjectId(String(userId))) return;
  const id = new mongoose.Types.ObjectId(String(userId));
  const essential = isEssentialKind(kind);
  try {
    const [preferences, platform] = await Promise.all([getPreferences(id), getPlatformSettings()]);
    const categoryEnabled = essential || preferences.notifications.categories[categoryForKind(kind)];
    if (!categoryEnabled) return;

    // Security notifications always remain in-app even if the user disables that channel.
    if (essential || (platform.notifications.inAppEnabled && preferences.notifications.channels.inApp)) {
      await Notification.create(
        [{ userId: id, kind, title, body, read: false }],
        session ? { session } : undefined
      );
    }

    // External side effects are deliberately skipped inside a DB transaction. The in-app record
    // participates in the transaction; email/push are sent by non-transactional notification calls.
    if (session) return;

    const deliveries: Promise<unknown>[] = [];
    if (platform.notifications.pushEnabled && preferences.notifications.channels.push && isPushConfigured()) deliveries.push(sendPushToUser(id));
    if (platform.notifications.emailEnabled && preferences.notifications.channels.email && isMailConfigured()) {
      deliveries.push((async () => {
        const recipient = await User.findById(id).select("email").lean();
        if (recipient?.email) await sendGmail(recipient.email, `RENTA: ${title}`.slice(0, 180), body.slice(0, 4000));
      })());
    }
    const results = await Promise.allSettled(deliveries);
    results.forEach((result) => {
      if (result.status === "rejected") console.error("Failed to deliver an optional RENTA notification:", result.reason);
    });
  } catch (error) {
    console.error("Failed to save or deliver notification:", error);
    if (session) throw error;
  }
}
