import axios from "axios";
import { translate } from "../i18n/translate";
import { clearAuth, getStoredUser, getToken, setStoredUser } from "../lib/authStorage";

// VITE_API_URL points at a separate API host (e.g. https://api.example.com/api/v1).
// When it is unset the client calls the same origin ("/api/v1"): the Vite dev server
// proxies it locally (so a phone on the LAN never calls its own localhost) and a
// hosting rewrite can proxy it in production.
const configuredApiUrl = import.meta.env.VITE_API_URL?.trim();
export const API_BASE_URL = (configuredApiUrl || "/api/v1").replace(/\/+$/, "");

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

/** Sign-in steps: never send a token, and a 401 here is a wrong password, not an ended session. */
const AUTH_ATTEMPT_PATHS = [
  "/auth/login",
  "/auth/register",
  "/auth/verify-otp",
  "/auth/forgot-password",
  "/auth/reset-password",
  "/auth/resend-otp",
];

/** Requests whose 401/403 must not trigger the "session ended" or password-change redirects. */
const NO_REDIRECT_PATHS = [...AUTH_ATTEMPT_PATHS, "/auth/logout"];

/** Exact path match (ignores query/hash), so "/auth/login-history" is not treated as "/auth/login". */
function matchesPath(url: string | undefined, paths: readonly string[]): boolean {
  const path = String(url ?? "").split(/[?#]/)[0].replace(/\/+$/, "");
  return paths.some((candidate) => path === candidate || path.endsWith(candidate));
}

api.interceptors.request.use((config) => {
  const token = getToken();

  if (token && !matchesPath(config.url, AUTH_ATTEMPT_PATHS)) {
    config.headers.Authorization = `Bearer ${token}`;
  } else if (config.headers) {
    delete config.headers.Authorization;
  }

  if (typeof FormData !== "undefined" && config.data instanceof FormData) {
    delete config.headers["Content-Type"];
  }

  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (!axios.isAxiosError(error)) return Promise.reject(error);

    // Network failure while the device is offline: apiErrorMessage() shows the offline text.
    if (!error.response && typeof navigator !== "undefined" && navigator.onLine === false) {
      (error as typeof error & { isOffline?: boolean }).isOffline = true;
    }

    const status = error.response?.status;
    const data: unknown = error.response?.data;
    const code = typeof data === "object" && data !== null && "code" in data && typeof data.code === "string"
      ? data.code
      : undefined;
    const exempt = matchesPath(error.config?.url, NO_REDIRECT_PATHS);

    if (!exempt && status === 403 && code === "PASSWORD_CHANGE_REQUIRED") {
      const user = getStoredUser();
      if (user && !user.mustChangePassword) setStoredUser({ ...user, mustChangePassword: true });
      if (window.location.pathname !== "/change-password") {
        window.location.assign("/change-password");
      }
    } else if (!exempt && (status === 401 || (status === 403 && code === "ACCOUNT_BLOCKED"))) {
      clearAuth();
      try {
        sessionStorage.setItem("renta_login_notice", translate("common.sessionEnded"));
      } catch {
        // The notice is optional.
      }
      if (!window.location.pathname.startsWith("/login")) {
        window.location.assign("/login");
      }
    }

    return Promise.reject(error);
  }
);

export default api;
