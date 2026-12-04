// STUB (Phase A) — owner: C5. Placeholder with the final props; the owner home view comes in Phase B.
import { useI18n } from "../../i18n/I18nProvider";

export interface OwnerHomeProps {
  onNavigate(view: string, extra?: Record<string, string>): void;
}

export default function OwnerHome({ onNavigate }: OwnerHomeProps) {
  const { t } = useI18n();

  return (
    <section style={{ display: "grid", gap: 12 }}>
      <h1 style={{ margin: 0, fontSize: 28, fontWeight: 650, letterSpacing: "-.045em" }}>{t("common.dashboard")}</h1>
      <p style={{ margin: 0, color: "var(--sw-muted)" }}>{t("common.comingSoon")}</p>
      <div>
        <button type="button" onClick={() => onNavigate("listings")}>
          {t("common.viewAll")}
        </button>
      </div>
    </section>
  );
}
