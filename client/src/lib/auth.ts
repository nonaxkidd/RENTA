// Auth helpers for the app. Every auth change dispatches the window event
// "renta-auth-changed" (PreferencesProvider reloads; useStoredUser re-renders).
import { useSyncExternalStore } from "react";
import api from "../services/api";
import {
  AUTH_CHANGED_EVENT,
  USER_KEY,
  clearAuth,
  getToken,
  parseStoredUser,
  readStoredUserRaw,
  setStoredUser,
  toStoredUser,
  type StoredUser,
} from "./authStorage";

export {
  ADMIN_PERMISSIONS,
  AUTH_CHANGED_EVENT,
  COMPARE_KEY,
  ROLES,
  TOKEN_KEY,
  USER_KEY,
  clearAuth,
  getStoredUser,
  getToken,
  hasPermission,
  homeForRole,
  isRole,
  parseStoredUser,
  setSession,
  setStoredUser,
  toStoredUser,
} from "./authStorage";
export type { AdminPermission, AuthChangeDetail, AuthChangeReason, Role, StoredUser } from "./authStorage";

/**
 * Signs out: revokes the server session (best effort, never throws), then
 * clears local auth data (token, user, compare tray) and notifies listeners.
 * Callers navigate afterwards, e.g. navigate("/login").
 */
export async function logout(): Promise<void> {
  if (getToken()) {
    try {
      await api.post("/auth/logout", undefined, { timeout: 5000 });
    } catch {
      // Offline, expired or already revoked: signing out locally is enough.
    }
  }
  clearAuth();
}

/** GET /auth/me → updates the cached user. Returns null when signed out or on failure. */
export async function refreshCurrentUser(): Promise<StoredUser | null> {
  const token = getToken();
  if (!token) return null;
  try {
    const response = await api.get<{ user?: unknown }>("/auth/me");
    const user = toStoredUser(response.data?.user);
    // Ignore a late answer that arrives after sign-out or a different sign-in.
    if (!user || getToken() !== token) return null;
    setStoredUser(user);
    return user;
  } catch {
    return null;
  }
}

let snapshotRaw: string | null = null;
let snapshotUser: StoredUser | null = null;
let snapshotTaken = false;

function storedUserSnapshot(): StoredUser | null {
  const raw = readStoredUserRaw();
  if (!snapshotTaken || raw !== snapshotRaw) {
    snapshotRaw = raw;
    snapshotUser = parseStoredUser(raw);
    snapshotTaken = true;
  }
  return snapshotUser;
}

function subscribeToStoredUser(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === USER_KEY) onChange();
  };
  window.addEventListener(AUTH_CHANGED_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(AUTH_CHANGED_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/** The cached user, re-rendering on every auth change (this tab or another). Treat it as read-only. */
export function useStoredUser(): StoredUser | null {
  return useSyncExternalStore(subscribeToStoredUser, storedUserSnapshot, () => null);
}
