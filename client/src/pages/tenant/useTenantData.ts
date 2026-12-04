// Data hooks for the tenant views (reservations, favorites, viewing history).
import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { apiErrorMessage } from "../../lib/apiError";
import api from "../../services/api";
import { toHistory, toListings, toReservations, type HistoryEntry, type TenantListing, type TenantReservation } from "./tenantShared";

interface Resource<T> {
  data: T;
  loading: boolean;
  error: string;
  reload: () => Promise<void>;
  setData: (update: (current: T) => T) => void;
}

function useResource<T>(path: string, parse: (body: unknown) => T, empty: T, fallbackKey: string, pollMs = 0): Resource<T> {
  const { t } = useI18n();
  const [data, setDataState] = useState<T>(empty);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const parseRef = useRef(parse);
  const messageRef = useRef(() => t(fallbackKey));

  useEffect(() => {
    parseRef.current = parse;
    messageRef.current = () => t(fallbackKey);
  });

  const reload = useCallback(async () => {
    try {
      const response = await api.get<unknown>(path);
      setDataState(parseRef.current(response.data));
      setError("");
    } catch (err: unknown) {
      setError(apiErrorMessage(err, messageRef.current()));
    } finally {
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    // Initial load (and polling); state is only set once the request settles.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetching on mount
    void reload();
    if (!pollMs) return undefined;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void reload();
    }, pollMs);
    return () => window.clearInterval(timer);
  }, [reload, pollMs]);

  const setData = useCallback((update: (current: T) => T) => setDataState(update), []);

  return { data, loading, error, reload, setData };
}

function bodyField(body: unknown, field: string): unknown {
  return typeof body === "object" && body !== null ? (body as Record<string, unknown>)[field] : undefined;
}

const EMPTY_RESERVATIONS: TenantReservation[] = [];
const EMPTY_LISTINGS: TenantListing[] = [];
const EMPTY_HISTORY: HistoryEntry[] = [];

const parseReservations = (body: unknown) => toReservations(bodyField(body, "reservations"));
const parseFavorites = (body: unknown) => toListings(bodyField(body, "favorites"));
const parseHistory = (body: unknown) => toHistory(bodyField(body, "history"));

/** GET /reservations/mine, refreshed every 30 s while the page is visible. */
export function useTenantReservations(): Resource<TenantReservation[]> {
  return useResource("/reservations/mine", parseReservations, EMPTY_RESERVATIONS, "tenant.reservations.loadError", 30000);
}

/** GET /favorites (saved listings). */
export function useTenantFavorites(): Resource<TenantListing[]> {
  return useResource("/favorites", parseFavorites, EMPTY_LISTINGS, "tenant.saved.loadError");
}

/** GET /history (recently viewed listings, newest first as the server returns them). */
export function useTenantHistory(): Resource<HistoryEntry[]> {
  return useResource("/history", parseHistory, EMPTY_HISTORY, "tenant.history.loadError");
}
