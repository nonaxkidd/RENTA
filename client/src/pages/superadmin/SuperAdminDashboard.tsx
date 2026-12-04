import { useState } from "react";
import { useLocation } from "react-router-dom";
import DashboardShell, { type ShellNavSection } from "../../components/shell/DashboardShell";
import AuditLogViewer from "../../components/AuditLogViewer";
import SettingsPage, { type SettingsSectionId } from "../settings/SettingsPage";
import { useStoredUser } from "../../lib/auth";
import SuperAdminOverview from "./SuperAdminOverview";
import AdminAccounts from "./AdminAccounts";
import PlatformSettingsPage from "./PlatformSettingsPage";
import SecurityCenter from "./SecurityCenter";
import NotificationsPage from "../NotificationsPage";
import "./superadmin.css";

type View = "overview" | "admins" | "audit" | "security" | "platform-settings" | "settings" | "notifications";

export default function SuperAdminDashboard() {
  const user = useStoredUser();
  const location = useLocation();
  const requested = new URLSearchParams(location.search);
  const [view, setView] = useState<View>(() => requested.get("view") === "settings" || requested.get("view") === "notifications" ? requested.get("view") as View : "overview");
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId>(() => (requested.get("section") as SettingsSectionId) || (requested.get("view") === "notifications" ? "notifications" : "account"));
  if (!user || user.role !== "superadmin") return null;
  const go = (next: string) => setView((next === "admins" || next === "admin-accounts" ? "admins" : next === "audit" || next === "security" || next === "platform-settings" || next === "settings" ? next : "overview"));
  const sections: ShellNavSection[] = [
    { id: "overview", label: "Overview", items: [{ id: "overview", label: "System overview", icon: "grid", active: view === "overview", onSelect: () => setView("overview") }] },
    { id: "administration", label: "Administration", items: [{ id: "admins", label: "Admin accounts", icon: "users", active: view === "admins", onSelect: () => setView("admins") }] },
    { id: "monitoring", label: "Monitoring", items: [{ id: "audit", label: "Audit logs", icon: "clipboard", active: view === "audit", onSelect: () => setView("audit") }, { id: "security", label: "Security center", icon: "shield", active: view === "security", onSelect: () => setView("security") }] },
    { id: "platform", label: "Platform", items: [{ id: "platform-settings", label: "RENTA settings", icon: "sliders", active: view === "platform-settings", onSelect: () => setView("platform-settings") }] },
  ];
  const content = view === "overview" ? <SuperAdminOverview onNavigate={go} />
    : view === "admins" ? <AdminAccounts />
    : view === "audit" ? <AuditLogViewer endpoint="/superadmin/audit" title="System-wide audit log" />
    : view === "security" ? <SecurityCenter />
    : view === "platform-settings" ? <PlatformSettingsPage />
    : view === "notifications" ? <NotificationsPage />
    : <SettingsPage role="superadmin" section={settingsSection} onSectionChange={setSettingsSection} onNavigate={go} />;

  return <DashboardShell
    role="superadmin"
    roleLabel="Super Admin"
    sections={sections}
    pageTitle="RENTA · Super Admin"
    user={user}
    onOpenNotifications={() => setView("notifications")}
    onOpenProfile={() => { setSettingsSection("account"); setView("settings"); }}
    onOpenSettings={() => { setSettingsSection("account"); setView("settings"); }}
    onOpenHelp={() => { setSettingsSection("help"); setView("settings"); }}
    onHome={() => setView("overview")}
  >{content}</DashboardShell>;
}
