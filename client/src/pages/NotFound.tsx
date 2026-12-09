// Catch-all route: unknown URLs get a small Swiss page with a link home
// (the user's dashboard when signed in, otherwise the landing page).
import { Link } from "react-router-dom";
import { useI18n } from "../i18n/I18nProvider";
import { getToken, homeForRole, useStoredUser } from "../lib/auth";
import { usePlatform } from "../lib/platform";
import "./NotFound.css";

export default function NotFound() {
  const { t } = useI18n();
  const { settings } = usePlatform();
  const user = useStoredUser();
  const home = user && getToken() ? homeForRole(user.role) : "/";

  return (
    <main className="nf-page">
      <div className="nf-panel">
        <Link to="/" className="nf-brand">
          <span className="nf-brand-mark" aria-hidden="true">R.</span>
          {settings.branding.platformName}
        </Link>
        <p className="nf-eyebrow">{t("common.notFound.eyebrow")}</p>
        <h1 className="nf-title">{t("common.notFound.title")}</h1>
        <p className="nf-text">{t("common.notFound.text")}</p>
        <Link to={home} className="nf-home">
          {t("common.goHome")}
        </Link>
      </div>
    </main>
  );
}
