// STUB (Phase A) — owner: C2. Placeholder with the final props; the profile view comes in Phase B.
import type { ReactNode } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { useStoredUser, type Role } from "../../lib/auth";

export interface ProfileViewProps {
  role: Role;
  onEdit(): void;
  onNavigate?(view: string): void;
  extra?: ReactNode;
}

export default function ProfileView({ role, onEdit, extra }: ProfileViewProps) {
  const { t } = useI18n();
  const user = useStoredUser();
  const name = [user?.firstName, user?.lastName].filter(Boolean).join(" ");

  return (
    <section style={{ display: "grid", gap: 12 }}>
      <h1 style={{ margin: 0, fontSize: 28, fontWeight: 650, letterSpacing: "-.045em" }}>{t("common.myProfile")}</h1>
      <p style={{ margin: 0 }}>
        <strong>{name}</strong> · {t(`common.role.${role}`)}
      </p>
      {user?.email ? <p style={{ margin: 0, color: "var(--sw-muted)" }}>{user.email}</p> : null}
      <div>
        <button type="button" onClick={onEdit}>
          {t("common.edit")}
        </button>
      </div>
      {extra}
    </section>
  );
}
