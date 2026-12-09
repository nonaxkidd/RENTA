/* eslint-disable react-refresh/only-export-components -- PreferencesProvider and usePreferences live together by design (SPEC §6.1). */
// User preferences: the server is the source of truth for signed-in users;
// localStorage ("renta_prefs") only caches display settings to avoid a flash.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { translate } from "../i18n/translate";
import { apiErrorMessage } from "../lib/apiError";
import { AUTH_CHANGED_EVENT, getToken } from "../lib/auth";
import api from "../services/api";
import {
  DEFAULT_PREFERENCES,
  FONT_SIZE_ZOOM,
  THEME_COLORS,
  mergePreferences,
  normalizePreferences,
  pickPatchedValues,
  readCachedPreferences,
  resolveTheme,
  writeCachedPreferences,
} from "./defaults";
import type { PreferencesPatch, ResolvedTheme, UserPreferences } from "./types";

export interface PreferencesContextValue {
  prefs: UserPreferences;
  /** False while a signed-in user's preferences are loading from the server. Wait for it before using location/notification prefs. */
  ready: boolean;
  /** True while a PATCH /me/preferences is in flight. */
  saving: boolean;
  /** Last load/save error message (already user-facing), or null. */
  error: string | null;
  /** Optimistic update; signed in: PATCH /me/preferences, reverting this patch and resolving false on failure. */
  update: (patch: PreferencesPatch) => Promise<boolean>;
  /** Signed in: GET /me/preferences. Signed out: re-read the local cache. */
  reload: () => Promise<void>;
  /** prefs.theme with "system" resolved against prefers-color-scheme. */
  resolvedTheme: ResolvedTheme;
}

const PreferencesContext = createContext<PreferencesContextValue>({
  prefs: DEFAULT_PREFERENCES,
  ready: true,
  saving: false,
  error: null,
  update: async () => false,
  reload: async () => {},
  resolvedTheme: "light",
});

const DARK_SCHEME_QUERY = "(prefers-color-scheme: dark)";

function subscribeToColorScheme(onChange: () => void): () => void {
  if (typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(DARK_SCHEME_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function systemPrefersDark(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia(DARK_SCHEME_QUERY).matches;
}

/** Same attributes the inline script in index.html sets before React mounts. */
function applyToDocument(prefs: UserPreferences, theme: ResolvedTheme): void {
  const root = document.documentElement;
  root.setAttribute("data-theme", theme);
  root.style.setProperty("--sw-zoom", String(FONT_SIZE_ZOOM[prefs.accessibility.fontSize]));
  root.setAttribute("data-density", prefs.accessibility.density);
  root.setAttribute("data-motion", prefs.accessibility.reducedMotion);
  root.setAttribute("data-focus", prefs.accessibility.enhancedFocus ? "enhanced" : "default");
  root.setAttribute("lang", prefs.language);
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
    meta.setAttribute("content", THEME_COLORS[theme]);
  });
}

function isObject(value: unknown): value is object {
  return typeof value === "object" && value !== null;
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<UserPreferences>(readCachedPreferences);
  const [ready, setReady] = useState<boolean>(() => !getToken());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const systemDark = useSyncExternalStore(subscribeToColorScheme, systemPrefersDark, () => false);
  const resolvedTheme = resolveTheme(prefs.theme, systemDark);

  /** Latest committed prefs for async callbacks. */
  const prefsRef = useRef(prefs);
  /** Increments per load; answers from older loads are ignored. */
  const loadSeq = useRef(0);
  /** Increments per save; only the newest save's answer replaces local state. */
  const saveSeq = useRef(0);
  const savesInFlight = useRef(0);

  const commit = useCallback((next: UserPreferences) => {
    prefsRef.current = next;
    setPrefs(next);
    writeCachedPreferences(next);
  }, []);

  const loadFromServer = useCallback((): Promise<void> => {
    const token = getToken();
    const seq = ++loadSeq.current;
    return api
      .get<{ preferences?: unknown }>("/me/preferences")
      .then((response) => {
        if (seq !== loadSeq.current || getToken() !== token) return;
        const serverPrefs = response.data?.preferences;
        // A save in flight will bring the canonical state; don't undo its optimistic change.
        if (isObject(serverPrefs) && savesInFlight.current === 0) commit(normalizePreferences(serverPrefs));
        setError(null);
      })
      .catch((err: unknown) => {
        if (seq !== loadSeq.current) return;
        setError(apiErrorMessage(err, translate("common.somethingWentWrong")));
      })
      .finally(() => {
        if (seq === loadSeq.current) setReady(true);
      });
  }, [commit]);

  const reload = useCallback(async (): Promise<void> => {
    if (getToken()) {
      await loadFromServer();
      return;
    }
    loadSeq.current += 1;
    commit(readCachedPreferences());
    setReady(true);
  }, [commit, loadFromServer]);

  const update = useCallback(
    async (patch: PreferencesPatch): Promise<boolean> => {
      const before = prefsRef.current;
      commit(mergePreferences(before, patch));
      if (!getToken()) return true;

      const seq = ++saveSeq.current;
      savesInFlight.current += 1;
      setSaving(true);
      setError(null);
      try {
        const response = await api.patch<{ preferences?: unknown }>("/me/preferences", patch);
        const serverPrefs = response.data?.preferences;
        if (seq === saveSeq.current && isObject(serverPrefs)) commit(normalizePreferences(serverPrefs));
        return true;
      } catch (err) {
        // Undo only what this patch changed (a newer patch may have succeeded meanwhile).
        commit(mergePreferences(prefsRef.current, pickPatchedValues(before, patch)));
        setError(apiErrorMessage(err, translate("common.notSaved")));
        return false;
      } finally {
        savesInFlight.current -= 1;
        if (savesInFlight.current === 0) setSaving(false);
      }
    },
    [commit],
  );

  // Signed in at startup: the server answer replaces the cached values.
  useEffect(() => {
    if (getToken()) void loadFromServer();
  }, [loadFromServer]);

  // Sign-in / sign-out (lib/auth dispatches "renta-auth-changed"). Profile edits keep the same token and are ignored.
  useEffect(() => {
    let lastToken = getToken();
    const onAuthChanged = () => {
      const token = getToken();
      if (token === lastToken) return;
      lastToken = token;
      if (token) {
        setReady(false);
        void loadFromServer();
      } else {
        loadSeq.current += 1;
        setError(null);
        setReady(true);
      }
    };
    window.addEventListener(AUTH_CHANGED_EVENT, onAuthChanged);
    return () => window.removeEventListener(AUTH_CHANGED_EVENT, onAuthChanged);
  }, [loadFromServer]);

  useLayoutEffect(() => {
    applyToDocument(prefs, resolvedTheme);
  }, [prefs, resolvedTheme]);

  const value = useMemo<PreferencesContextValue>(
    () => ({ prefs, ready, saving, error, update, reload, resolvedTheme }),
    [prefs, ready, saving, error, update, reload, resolvedTheme],
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences(): PreferencesContextValue {
  return useContext(PreferencesContext);
}
