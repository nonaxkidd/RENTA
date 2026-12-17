// System overview for super admins (SPEC §5.3): grouped counts, workload, security, recent activity, admin accounts.
import { Icon, type IconName } from "../../components/shell/icons";
import { useI18n } from "../../i18n/I18nProvider";
import type { SuperAdminOverview as OverviewData } from "../../types/api";
import { asRole, asStatus, isRecord, list, normalizeAuditEntries, num, optStr, str, useResource } from "./saCommon";
import { EmptyState, LoadError, LoadingBlock, PageHeader, RoleBadge, StatusBadge } from "./saComponents";

export interface SuperAdminOverviewProps {
  onNavigate(view: string): void;
}

function section(raw: unknown, key: string): Record<string, unknown> {
  return isRecord(raw) && isRecord(raw[key]) ? (raw[key] as Record<string, unknown>) : {};
}

function normalizeOverview(raw: unknown): OverviewData {
  const users = section(raw, "users");
  const listings = section(raw, "listings");
  const reservations = section(raw, "reservations");
  const administration = section(raw, "administration");
  const workload = section(administration, "workload");
  const security = section(raw, "security");
  return {
    users: {
      tenants: num(users.tenants),
      owners: num(users.owners),
      admins: num(users.admins),
      superadmins: num(users.superadmins),
      total: num(users.total),
      active: num(users.active),
      pending: num(users.pending),
      deactivated: num(users.deactivated),
      archived: num(users.archived),
    },
    listings: {
      total: num(listings.total),
      pending: num(listings.pending),
      approved: num(listings.approved),
      rejected: num(listings.rejected),
      archived: num(listings.archived),
    },
    reservations: {
      total: num(reservations.total),
      pending: num(reservations.pending),
      confirmed: num(reservations.confirmed),
      cancelled: num(reservations.cancelled),
      rejected: num(reservations.rejected),
      expired: num(reservations.expired),
    },
    administration: {
      totalActions: num(administration.totalActions),
      actionsLast7Days: num(administration.actionsLast7Days),
      recentActivity: normalizeAuditEntries(administration.recentActivity).slice(0, 10),
      workload: {
        ownersAwaitingReview: num(workload.ownersAwaitingReview),
        listingsAwaitingApproval: num(workload.listingsAwaitingApproval),
        openSupportRequests: num(workload.openSupportRequests),
      },
      adminAccounts: list(administration.adminAccounts)
        .filter(isRecord)
        .map((account) => ({
          _id: str(account._id),
          name: str(account.name),
          email: str(account.email),
          role: asRole(account.role) === "superadmin" ? ("superadmin" as const) : ("admin" as const),
          status: asStatus(account.status),
          lastLoginAt: optStr(account.lastLoginAt),
          activeSessions: num(account.activeSessions),
          actions30d: num(account.actions30d),
        })),
    },
    security: {
      failedLoginsLast24h: num(security.failedLoginsLast24h),
      activeSessions: num(security.activeSessions),
      flaggedCount: num(security.flaggedCount),
    },
  };
}

interface Tile {
  label: string;
  value: number;
  hint?: string;
  tone?: "warning" | "danger";
  action?: { label: string; view: string; icon: IconName };
}

function StatGroup({ title, tiles, onNavigate }: { title: string; tiles: Tile[]; onNavigate(view: string): void }) {
  const { formatNumber } = useI18n();
  return (
    <section className="sa-group" aria-label={title}>
      <h2 className="sw-section-title">{title}</h2>
      <div className="sw-stat-grid">
        {tiles.map((tile) => (
          <div key={tile.label} className={`sw-stat sa-stat${tile.tone ? ` sa-stat--${tile.tone}` : ""}`}>
            <span className="sw-stat__label">{tile.label}</span>
            <span className="sw-stat__value">{formatNumber(tile.value)}</span>
            {tile.hint ? <span className="sw-stat__hint">{tile.hint}</span> : null}
            {tile.action ? (
              <button
                type="button"
                className="sw-btn sw-btn--ghost sw-btn--sm sa-stat__action"
                onClick={() => onNavigate(tile.action!.view)}
              >
                <Icon name={tile.action.icon} size={16} />
                {tile.action.label}
              </button>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  );
}

export default function SuperAdminOverview({ onNavigate }: SuperAdminOverviewProps) {
  const { t, formatDateTime, formatRelative, formatNumber } = useI18n();
  const overview = useResource("/superadmin/overview", normalizeOverview);
  const data = overview.data;

  return (
    <div className="sa-page">
      <PageHeader
        eyebrow={t("superadmin.eyebrow")}
        title={t("superadmin.overview.title")}
        subtitle={t("superadmin.overview.subtitle")}
        actions={
          <button type="button" className="sw-btn sw-btn--secondary" onClick={overview.reload} disabled={overview.loading}>
            <Icon name="refresh" size={16} />
            {t("common.refresh")}
          </button>
        }
      />

      {overview.error ? <LoadError message={overview.error} onRetry={overview.reload} /> : null}
      {!data && overview.loading ? <LoadingBlock rows={4} /> : null}

      {data ? (
        <>
          <StatGroup
            title={t("superadmin.overview.group.workload")}
            onNavigate={onNavigate}
            tiles={[
              {
                label: t("superadmin.overview.stat.ownersAwaitingReview"),
                value: data.administration.workload.ownersAwaitingReview,
                tone: data.administration.workload.ownersAwaitingReview > 0 ? "warning" : undefined,
              },
              {
                label: t("superadmin.overview.stat.listingsAwaitingApproval"),
                value: data.administration.workload.listingsAwaitingApproval,
                tone: data.administration.workload.listingsAwaitingApproval > 0 ? "warning" : undefined,
              },
              {
                label: t("superadmin.overview.stat.openSupportRequests"),
                value: data.administration.workload.openSupportRequests,
                tone: data.administration.workload.openSupportRequests > 0 ? "warning" : undefined,
              },
            ]}
          />
          <StatGroup
            title={t("superadmin.overview.group.security")}
            onNavigate={onNavigate}
            tiles={[
              {
                label: t("superadmin.overview.stat.failedLogins24h"),
                value: data.security.failedLoginsLast24h,
                tone: data.security.failedLoginsLast24h > 0 ? "warning" : undefined,
              },
              { label: t("superadmin.overview.stat.activeSessions"), value: data.security.activeSessions },
              {
                label: t("superadmin.overview.stat.flagged"),
                value: data.security.flaggedCount,
                tone: data.security.flaggedCount > 0 ? "danger" : undefined,
                action: { label: t("superadmin.overview.cta.openSecurity"), view: "security", icon: "shield" },
              },
            ]}
          />
          <StatGroup
            title={t("superadmin.overview.group.users")}
            onNavigate={onNavigate}
            tiles={[
              { label: t("superadmin.overview.stat.tenants"), value: data.users.tenants },
              { label: t("superadmin.overview.stat.owners"), value: data.users.owners },
              { label: t("superadmin.overview.stat.admins"), value: data.users.admins },
              { label: t("superadmin.overview.stat.superadmins"), value: data.users.superadmins },
              { label: t("superadmin.overview.stat.active"), value: data.users.active },
              { label: t("superadmin.overview.stat.pending"), value: data.users.pending },
              { label: t("superadmin.overview.stat.deactivated"), value: data.users.deactivated },
              { label: t("superadmin.overview.stat.archived"), value: data.users.archived },
            ]}
          />
          <StatGroup
            title={t("superadmin.overview.group.listings")}
            onNavigate={onNavigate}
            tiles={[
              { label: t("superadmin.overview.stat.total"), value: data.listings.total },
              { label: t("superadmin.overview.stat.pending"), value: data.listings.pending },
              { label: t("superadmin.overview.stat.approved"), value: data.listings.approved },
              { label: t("superadmin.overview.stat.rejected"), value: data.listings.rejected },
              { label: t("superadmin.overview.stat.archived"), value: data.listings.archived },
            ]}
          />
          <StatGroup
            title={t("superadmin.overview.group.reservations")}
            onNavigate={onNavigate}
            tiles={[
              { label: t("superadmin.overview.stat.total"), value: data.reservations.total },
              { label: t("superadmin.overview.stat.pending"), value: data.reservations.pending },
              { label: t("superadmin.overview.stat.confirmed"), value: data.reservations.confirmed },
              { label: t("superadmin.overview.stat.cancelled"), value: data.reservations.cancelled },
              { label: t("superadmin.overview.stat.rejected"), value: data.reservations.rejected },
              { label: t("superadmin.overview.stat.expired"), value: data.reservations.expired },
            ]}
          />
          <StatGroup
            title={t("superadmin.overview.group.administration")}
            onNavigate={onNavigate}
            tiles={[
              { label: t("superadmin.overview.stat.totalActions"), value: data.administration.totalActions },
              { label: t("superadmin.overview.stat.actionsLast7Days"), value: data.administration.actionsLast7Days },
            ]}
          />

          <div className="sa-overview-columns">
            <section className="sw-card sa-card" aria-labelledby="sa-recent-title">
              <div className="sa-card__head">
                <h2 id="sa-recent-title" className="sw-section-title">
                  {t("superadmin.overview.recentActivity")}
                </h2>
                <button type="button" className="sw-btn sw-btn--ghost sw-btn--sm" onClick={() => onNavigate("audit")}>
                  {t("superadmin.overview.cta.openAudit")}
                  <Icon name="chevronRight" size={16} />
                </button>
              </div>
              {data.administration.recentActivity.length === 0 ? (
                <EmptyState
                  title={t("superadmin.overview.noActivity")}
                  text={t("superadmin.overview.noActivityText")}
                  action={
                    <button type="button" className="sw-btn sw-btn--secondary sw-btn--sm" onClick={() => onNavigate("audit")}>
                      <Icon name="clipboard" size={16} />
                      {t("superadmin.overview.cta.openAudit")}
                    </button>
                  }
                />
              ) : (
                <ul className="sa-activity">
                  {data.administration.recentActivity.map((entry) => (
                    <li key={entry._id} className="sa-activity__item">
                      <p className="sa-activity__main">
                        <strong>{entry.action}</strong>
                        {entry.targetLabel ? <span className="sa-activity__target">{entry.targetLabel}</span> : null}
                      </p>
                      <p className="sa-meta">
                        {entry.actorName || t("audit.systemActor")} ·{" "}
                        <time dateTime={entry.createdAt} title={formatDateTime(entry.createdAt)}>
                          {formatRelative(entry.createdAt)}
                        </time>
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="sw-card sa-card" aria-labelledby="sa-admins-title">
              <div className="sa-card__head">
                <h2 id="sa-admins-title" className="sw-section-title">
                  {t("superadmin.overview.adminStatus")}
                </h2>
                <button type="button" className="sw-btn sw-btn--ghost sw-btn--sm" onClick={() => onNavigate("admins")}>
                  {t("superadmin.overview.cta.manageAdmins")}
                  <Icon name="chevronRight" size={16} />
                </button>
              </div>
              {data.administration.adminAccounts.length === 0 ? (
                <EmptyState title={t("superadmin.overview.noAdmins")} />
              ) : (
                <div className="sw-table-wrap">
                  <table className="sw-table">
                    <thead>
                      <tr>
                        <th scope="col">{t("common.name")}</th>
                        <th scope="col">{t("common.role")}</th>
                        <th scope="col">{t("common.status")}</th>
                        <th scope="col">{t("superadmin.lastSignIn")}</th>
                        <th scope="col" className="sa-num">{t("superadmin.activeSessions")}</th>
                        <th scope="col" className="sa-num">{t("superadmin.actions30d")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.administration.adminAccounts.map((account) => (
                        <tr key={account._id || account.email}>
                          <td>
                            <span className="sa-cell-title">{account.name || account.email}</span>
                            <span className="sa-meta">{account.email}</span>
                          </td>
                          <td>
                            <RoleBadge role={account.role} />
                          </td>
                          <td>
                            <StatusBadge status={account.status} />
                          </td>
                          <td>{account.lastLoginAt ? formatDateTime(account.lastLoginAt) : t("common.never")}</td>
                          <td className="sa-num">{formatNumber(account.activeSessions)}</td>
                          <td className="sa-num">{formatNumber(account.actions30d)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}
