import { useState } from "react";
import { usePlatform } from "../lib/platform";
import { Icon } from "./shell/icons";

export default function AnnouncementBanner() {
  const { settings } = usePlatform();
  const [dismissed, setDismissed] = useState(false);
  const announcement = settings.announcement;
  if (!announcement.enabled || !announcement.message || dismissed) return null;
  return <div className={`renta-announcement renta-announcement--${announcement.tone}`} role="status"><Icon name="info" size={16} /><span>{announcement.message}</span><button type="button" aria-label="Dismiss announcement" onClick={() => setDismissed(true)}>×</button></div>;
}
