// STUB (Phase A) — owner: C2. Public route page; the privacy content comes in Phase B.
import { Link } from "react-router-dom";
import { useI18n } from "../../i18n/I18nProvider";

export default function PrivacyPage() {
  const { t } = useI18n();

  return (
    <main style={{ maxWidth: 760, margin: "0 auto", padding: "48px 16px", display: "grid", gap: 16 }}>
      <Link to="/">{t("common.back")}</Link>
      <h1 style={{ margin: 0, fontSize: 32, fontWeight: 650, letterSpacing: "-.045em" }}>{t("common.privacyPolicy")}</h1>
      <p style={{ margin: 0, color: "var(--sw-muted)" }}>{t("common.comingSoon")}</p>
    </main>
  );
}
