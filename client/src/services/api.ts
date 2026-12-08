import axios from "axios";

// Leave VITE_API_URL unset in local development. The dev server proxies
// /api to the API, so a phone on the same network does not call its own localhost.
const configuredApiUrl = import.meta.env.VITE_API_URL?.trim();
const apiBaseUrl = (
  configuredApiUrl || (import.meta.env.DEV ? "/api/v1" : "http://localhost:5000/api/v1")
).replace(/\/+$/, "");

const api = axios.create({
  baseURL: apiBaseUrl,
  headers: {
    "Content-Type": "application/json",
  },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("renta_token");
  const url = String(config.url ?? "");
  const authAttempt = [
    "/auth/login",
    "/auth/register",
    "/auth/verify-otp",
    "/auth/forgot-password",
    "/auth/verify-reset-code",
    "/auth/reset-password",
    "/auth/resend-otp",
  ].some((path) => url.includes(path));

  if (token && !authAttempt) {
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
  (error) => {
    const status = error.response?.status;
    const url = String(error.config?.url ?? "");
    const authAttempt = [
      "/auth/login",
      "/auth/register",
      "/auth/verify-otp",
      "/auth/forgot-password",
      "/auth/verify-reset-code",
      "/auth/reset-password",
      "/auth/resend-otp",
    ].some((path) => url.includes(path));
    const sessionEnded = status === 401 || (status === 403 && error.response?.data?.code === "ACCOUNT_BLOCKED");

    if (!authAttempt && sessionEnded) {
      localStorage.removeItem("renta_token");
      localStorage.removeItem("renta_user");
      sessionStorage.setItem("renta_login_notice", "Your session ended. Sign in again.");
      if (!window.location.pathname.startsWith("/login")) {
        window.location.assign("/login");
      }
    }

    return Promise.reject(error);
  }
);

export default api;
