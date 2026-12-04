import { useCallback, useEffect, useState } from "react";
import api from "../services/api";

export interface AppNotification {
  _id: string;
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
}

export function useNotificationFeed() {
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const reload = useCallback(async () => {
    if (!localStorage.getItem("renta_token")) return;
    try {
      const response = await api.get("/notifications");
      setItems(response.data.notifications ?? []);
      setUnread(response.data.unread ?? 0);
    } catch {
      setItems([]);
      setUnread(0);
    }
  }, []);
  useEffect(() => {
    let active = true;
    const fetchFeed = () => {
      if (!localStorage.getItem("renta_token")) return;
      api.get("/notifications").then(({ data }) => {
        if (!active) return;
        setItems(data.notifications ?? []);
        setUnread(data.unread ?? 0);
      }).catch(() => {
        if (active) { setItems([]); setUnread(0); }
      });
    };
    fetchFeed();
    const timer = window.setInterval(fetchFeed, 30000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  async function markRead(id: string) {
    await api.patch(`/notifications/${id}/read`);
    await reload();
  }
  return { items, unread, markRead, reload };
}
