import type { AppNotification } from "./useNotificationFeed";
import { useI18n } from "../i18n/I18nProvider";

export function NotificationList({ items, onRead }: { items: AppNotification[]; onRead: (id: string) => void }) {
  const { t, formatDateTime } = useI18n();
  if (items.length === 0) return <div className="sw-empty"><p className="sw-empty__title">{t("notifications.emptyTitle")}</p><p className="sw-empty__text">{t("notifications.emptyDescription")}</p></div>;
  return <div className="renta-notification-list">{items.map((item) => <button key={item._id} type="button" className={`renta-notification${item.read ? " is-read" : " is-unread"}`} onClick={() => onRead(item._id)}><span className="renta-notification__marker" aria-hidden="true" /><span className="renta-notification__content"><strong>{item.title}</strong><span>{item.body}</span><small>{formatDateTime(item.createdAt)}</small></span><span className="renta-notification__state">{item.read ? t("notifications.read") : t("notifications.unread")}</span></button>)}</div>;
}
