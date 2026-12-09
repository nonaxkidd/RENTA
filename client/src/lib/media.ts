// Resolves media paths the API returns (e.g. "/api/v1/media/avatars/<file>").
import api from "../services/api";

/**
 * Origin of the API when it lives on another host (absolute VITE_API_URL,
 * e.g. "https://api.example.com/api/v1" → "https://api.example.com"); "" when
 * the API is same-origin ("/api/v1").
 */
export function apiOrigin(): string {
  const base = String(api.defaults.baseURL ?? "");
  if (!/^https?:\/\//i.test(base)) return "";
  return base.replace(/\/+$/, "").replace(/\/api\/v1$/i, "");
}

/**
 * - absolute http(s), blob: and data:image/ URLs pass through;
 * - paths starting with "/api/" get the API origin when the API is on another host;
 * - other relative paths are returned as is;
 * - empty input and other schemes (javascript:, file:, …) give undefined.
 */
export function mediaUrl(pathOrUrl?: string | null): string | undefined {
  if (typeof pathOrUrl !== "string") return undefined;
  const value = pathOrUrl.trim();
  if (!value) return undefined;
  if (/^https?:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      // Older local uploads may have saved localhost:5000 or the Vite dev host
      // as an absolute URL. Rebase those API paths onto the current app origin
      // (or the configured API origin) to avoid mixed-content/port mismatches.
      const isLocalHost = url.hostname === "localhost"
        || url.hostname === "127.0.0.1"
        || url.hostname === "::1";
      if (isLocalHost && url.pathname.startsWith("/api/")) {
        return `${apiOrigin()}${url.pathname}${url.search}${url.hash}`;
      }
      return value;
    } catch {
      return undefined;
    }
  }
  if (/^(blob:|data:image\/)/i.test(value)) return value;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return undefined;
  if (value.startsWith("/api/")) return `${apiOrigin()}${value}`;
  return value;
}
