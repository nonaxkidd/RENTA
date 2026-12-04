// STUB (Phase A) — owner: C1. Minimal working layout (sidebar + main) so dashboards render while the real shell is built.
import { useState, type CSSProperties, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useI18n } from "../../i18n/I18nProvider";
import { logout, type Role } from "../../lib/auth";
import { usePlatform } from "../../lib/platform";
import { Icon, type IconName } from "./icons";
import "./DashboardShell.css";

export interface ShellNavItem {
  id: string;
  label: string;
  icon: IconName;
  onSelect: () => void;
  active?: boolean;
  badge?: number;
  hidden?: boolean;
}

export interface ShellNavSection {
  id: string;
  label?: string;
  items: ShellNavItem[];
  collapsible?: boolean;
  defaultCollapsed?: boolean;
}

export interface DashboardShellProps {
  role: Role;
  roleLabel: string;
  sections: ShellNavSection[];
  pageTitle?: string;
  user: { firstName?: string; lastName?: string; email?: string; avatarUrl?: string };
  notificationCount?: number;
  onOpenNotifications: () => void;
  onOpenProfile: () => void;
  onOpenSettings: () => void;
  onOpenHelp: () => void;
  onHome: () => void;
  children: ReactNode;
}

const itemStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 12,
  width: "100%",
  minHeight: "var(--sw-nav-item-h, 40px)",
  padding: "0 12px",
  border: 0,
  borderLeft: "3px solid transparent",
  borderRadius: "var(--sw-radius)",
  background: "transparent",
  color: "var(--sw-ink-2)",
  font: "inherit",
  fontSize: 14,
  textAlign: "left",
  cursor: "pointer",
};

const activeItemStyle: CSSProperties = {
  ...itemStyle,
  borderLeftColor: "var(--sw-green)",
  background: "var(--sw-green-soft)",
  color: "var(--sw-green)",
  fontWeight: 600,
};

const badgeStyle: CSSProperties = {
  marginLeft: "auto",
  padding: "2px 8px",
  borderRadius: "var(--sw-radius)",
  background: "var(--sw-green-fill)",
  color: "var(--sw-on-accent)",
  fontSize: 11.5,
  fontWeight: 700,
};

const sectionLabelStyle: CSSProperties = {
  margin: "16px 12px 6px",
  color: "var(--sw-muted)",
  fontSize: 11,
  fontWeight: 700,
  letterSpacing: ".12em",
  textTransform: "uppercase",
};

function NavButton({ label, icon, onClick, active, badge }: {
  label: string;
  icon: IconName;
  onClick: () => void;
  active?: boolean;
  badge?: number;
}) {
  return (
    <button type="button" style={active ? activeItemStyle : itemStyle} aria-current={active ? "page" : undefined} onClick={onClick}>
      <Icon name={icon} />
      <span>{label}</span>
      {badge ? <span style={badgeStyle}>{badge}</span> : null}
    </button>
  );
}

export default function DashboardShell({
  role,
  roleLabel,
  sections,
  pageTitle,
  user,
  notificationCount,
  onOpenNotifications,
  onOpenProfile,
  onOpenSettings,
  onOpenHelp,
  onHome,
  children,
}: DashboardShellProps) {
  const navigate = useNavigate();
  const { t } = useI18n();
  const { settings } = usePlatform();
  const [mobileOpen, setMobileOpen] = useState(false);
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email || roleLabel;

  async function handleLogout() {
    await logout();
    navigate("/login", { replace: true });
  }

  return (
    <div
      className={`sw-shell${mobileOpen ? " sw-shell--mobile-open" : ""}`}
      data-role={role}
      style={{
        display: "flex",
        flexWrap: "wrap",
        minHeight: "calc(100vh / var(--sw-zoom, 1))",
        background: "var(--sw-paper)",
        color: "var(--sw-ink)",
        fontFamily: "var(--sw-font)",
      }}
    >
      {mobileOpen ? <button type="button" className="sw-shell__backdrop" aria-label="Close navigation" onClick={() => setMobileOpen(false)} /> : null}
      <aside
        className={`sw-shell__sidebar${mobileOpen ? " is-open" : ""}`}
        data-print-hide
        style={{
          flex: "1 1 248px",
          maxWidth: 248,
          display: "flex",
          flexDirection: "column",
          gap: 8,
          padding: 16,
          background: "var(--sw-surface)",
          borderRight: "1px solid var(--sw-line)",
        }}
      >
        <button
          type="button"
          onClick={() => { onHome(); setMobileOpen(false); }}
          style={{ ...itemStyle, color: "var(--sw-ink)", fontSize: 18, fontWeight: 650, letterSpacing: "-.045em" }}
        >
          <span aria-hidden="true" style={{ color: "var(--sw-green)" }}>R.</span>
          <span>{settings.branding.platformName}</span>
        </button>

        <div style={{ padding: "8px 12px", borderBottom: "1px solid var(--sw-line)" }}>
          <div style={{ fontWeight: 600 }}>{name}</div>
          <div style={{ color: "var(--sw-muted)", fontSize: 12.5 }}>{roleLabel}</div>
        </div>

        <nav aria-label={roleLabel}>
          {sections.map((section) => {
            const items = section.items.filter((item) => !item.hidden);
            if (items.length === 0) return null;
            return (
              <div key={section.id}>
                {section.label ? <p style={sectionLabelStyle}>{section.label}</p> : null}
                {items.map((item) => (
                  <NavButton
                    key={item.id}
                    label={item.label}
                    icon={item.icon}
                    onClick={() => { item.onSelect(); setMobileOpen(false); }}
                    active={item.active}
                    badge={item.badge}
                  />
                ))}
              </div>
            );
          })}
        </nav>

        <div style={{ marginTop: "auto", paddingTop: 8, borderTop: "1px solid var(--sw-line)" }}>
          <NavButton label={t("common.notifications")} icon="bell" onClick={() => { onOpenNotifications(); setMobileOpen(false); }} badge={notificationCount} />
          <NavButton label={t("common.myProfile")} icon="user" onClick={() => { onOpenProfile(); setMobileOpen(false); }} />
          <NavButton label={t("common.settings")} icon="settings" onClick={() => { onOpenSettings(); setMobileOpen(false); }} />
          <NavButton label={t("common.helpSupport")} icon="help" onClick={() => { onOpenHelp(); setMobileOpen(false); }} />
          <NavButton label={t("common.logout")} icon="logout" onClick={() => void handleLogout()} />
        </div>
      </aside>

      <main className="sw-shell__main" id="main-content" style={{ flex: "999 1 320px", minWidth: 0 }}>
        {pageTitle ? (
          <div
            className="sw-shell__topbar"
            data-print-hide
            style={{
              height: 60,
              display: "flex",
              alignItems: "center",
              padding: "0 24px",
              background: "var(--sw-surface)",
              borderBottom: "1px solid var(--sw-line)",
              fontWeight: 600,
            }}
          >
            <button type="button" className="sw-shell__mobile-toggle" aria-label="Open navigation" aria-expanded={mobileOpen} onClick={() => setMobileOpen(true)}><Icon name="menu" size={20} /></button>
            {pageTitle}
          </div>
        ) : null}
        <div className="sw-shell__content" style={{ maxWidth: 1200, margin: "0 auto", padding: "24px clamp(16px, 3vw, 32px)" }}>
          {children}
        </div>
      </main>
    </div>
  );
}
