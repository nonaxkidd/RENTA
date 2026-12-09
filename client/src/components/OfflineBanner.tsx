import { useEffect, useState } from "react";
import { Icon } from "./shell/icons";
import { useI18n } from "../i18n/I18nProvider";

export default function OfflineBanner() {
  const { t } = useI18n();
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  if (online) return null;
  return <div className="renta-offline-banner" role="status" aria-live="polite"><Icon name="wifiOff" size={16} /> <span>{t("pwa.offline.title")}</span><span>{t("pwa.offline.detail")}</span></div>;
}
