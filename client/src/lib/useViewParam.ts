// URL-synced dashboard views: /<home>?view=<id>(&section=<id>).
import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";

/**
 * The current `?view=` (falls back when missing or not in `views`) and a setter
 * that navigates to `?view=<next>` plus `extra` params. Other params are dropped
 * because they belong to the previous view. Selecting the current URL again
 * replaces the history entry instead of adding a duplicate.
 */
export function useViewParam<T extends string>(
  views: readonly T[],
  fallback: T,
): [T, (view: T, extra?: Record<string, string>) => void] {
  const [searchParams, setSearchParams] = useSearchParams();
  const raw = searchParams.get("view");
  const view = raw !== null && (views as readonly string[]).includes(raw) ? (raw as T) : fallback;

  const setView = useCallback(
    (next: T, extra?: Record<string, string>) => {
      const params = new URLSearchParams();
      params.set("view", next);
      if (extra) {
        for (const [key, value] of Object.entries(extra)) {
          if (key !== "view") params.set(key, value);
        }
      }
      setSearchParams(params, { replace: params.toString() === searchParams.toString() });
    },
    [searchParams, setSearchParams],
  );

  return [view, setView];
}

/**
 * One search param (e.g. `?section=` or `?filter=`) and a setter that keeps every
 * other param. `null` or "" removes it. Pushes a history entry unless `replace`.
 */
export function useSearchParamValue(
  name: string,
): [string | null, (value: string | null, options?: { replace?: boolean }) => void] {
  const [searchParams, setSearchParams] = useSearchParams();
  const value = searchParams.get(name);

  const setValue = useCallback(
    (next: string | null, options?: { replace?: boolean }) => {
      setSearchParams(
        (previous) => {
          const params = new URLSearchParams(previous);
          if (next === null || next === "") params.delete(name);
          else params.set(name, next);
          return params;
        },
        { replace: options?.replace },
      );
    },
    [name, setSearchParams],
  );

  return [value, setValue];
}
