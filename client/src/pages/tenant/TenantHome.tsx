// STUB (Phase A) — owner: C6. Placeholder with the final props; the tenant home view comes in Phase B.
import { useI18n } from "../../i18n/I18nProvider";

export interface TenantHomeProps {
  onNavigate(view: string, extra?: Record<string, string>): void;
}

export default function TenantHome({ onNavigate }: TenantHomeProps) {
  const { t } = useI18n();

  return (
    <section style={{ display: "grid", gap: 12 }}>
      <h1 style={{ margin: 0, fontSize: 28, fontWeight: 650, letterSpacing: "-.045em" }}>{t("common.dashboard")}</h1>
      <p style={{ margin: 0, color: "var(--sw-muted)" }}>{t("common.comingSoon")}</p>
      <div>
        <button type="button" onClick={() => onNavigate("discover")}>
          {t("common.viewAll")}
        </button>
      </div>
    </section>
  );
}
