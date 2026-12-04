// Loads one admin API resource while `enabled` (the view is open). The result is
// keyed by path + reload count, so no state is set synchronously inside the effect.
import { useCallback, useEffect, useState } from "react";
import api from "../../services/api";
import { useI18n } from "../../i18n/I18nProvider";
import { apiErrorMessage } from "../../lib/apiError";

interface Result<T> {
  key: string;
  data: T | null;
  error: string;
}

export interface AdminData<T> {
  /** Latest data (kept while a reload or a new filter is loading). */
  data: T | null;
  /** Error for the current request, "" otherwise. */
  error: string;
  loading: boolean;
  reload: () => void;
}

export function useAdminData<T>(path: string, enabled: boolean): AdminData<T> {
  const { t } = useI18n();
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<Result<T> | null>(null);
  const key = `${path}#${version}`;

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    api.get<T>(path).then(
      (response) => {
        if (!cancelled) setResult({ key, data: response.data, error: "" });
      },
      (err: unknown) => {
        if (!cancelled) setResult({ key, data: null, error: apiErrorMessage(err, t("admin.loadError")) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [path, enabled, key, t]);

  const reload = useCallback(() => setVersion((value) => value + 1), []);
  const current = result?.key === key;

  return {
    data: result?.data ?? null,
    error: current ? (result?.error ?? "") : "",
    loading: enabled && !current,
    reload,
  };
}
