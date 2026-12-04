import { useRegisterSW } from "virtual:pwa-register/react";
import { Icon } from "./shell/icons";
import { useI18n } from "../i18n/I18nProvider";

export default function PwaUpdatePrompt() {
  const { t } = useI18n();
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      if (registration) window.setInterval(() => { void registration.update(); }, 60 * 60 * 1000);
    },
  });
  if (!needRefresh) return null;
  return <div className="renta-update-banner" role="status"><span>{t("pwa.update.available", { name: "RENTA" })}</span><button type="button" className="sw-btn sw-btn--primary sw-btn--sm" onClick={() => void updateServiceWorker(true)}><Icon name="refresh" size={15} /> {t("pwa.update.reload")}</button></div>;
}
