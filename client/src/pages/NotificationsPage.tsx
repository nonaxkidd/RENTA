import { NotificationList } from "../components/NotificationList";
import { useNotificationFeed } from "../components/useNotificationFeed";
import { Icon } from "../components/shell/icons";
import { useI18n } from "../i18n/I18nProvider";

export default function NotificationsPage() {
  const feed = useNotificationFeed();
  const { t } = useI18n();
  return <section className="renta-notifications-page">
    <header className="sw-page-header"><div><p className="sw-page-header__eyebrow">RENTA / ACCOUNT</p><h1 className="sw-page-header__title">{t("notifications.title")}</h1><p className="sw-page-header__subtitle">{t("notifications.description")}</p></div><button type="button" className="sw-btn sw-btn--secondary" onClick={() => void feed.reload()}><Icon name="refresh" size={15} /> {t("common.refresh")}</button></header>
    <div className="renta-notifications-summary"><strong>{feed.unread}</strong><span>{t("notifications.unreadCount")}</span></div>
    <NotificationList items={feed.items} onRead={(id) => void feed.markRead(id)} />
  </section>;
}
