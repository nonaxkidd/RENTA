// Turns any thrown value into a message that is safe to show the user.
import axios from "axios";
import { translate } from "../i18n/translate";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** True for requests that failed because the device is offline (services/api.ts marks them `isOffline`). */
export function isOfflineError(err: unknown): boolean {
  if (isRecord(err) && err.isOffline === true) return true;
  if (axios.isAxiosError(err) && !err.response) {
    return typeof navigator !== "undefined" && navigator.onLine === false;
  }
  return false;
}

/** HTTP status of a failed API request, if there was a response. */
export function apiErrorStatus(err: unknown): number | undefined {
  return axios.isAxiosError(err) ? err.response?.status : undefined;
}

/** Machine-readable `code` from the server's JSON error, e.g. "PROTECTED_ACCOUNT". */
export function apiErrorCode(err: unknown): string | undefined {
  if (!axios.isAxiosError(err)) return undefined;
  const data: unknown = err.response?.data;
  return isRecord(data) && typeof data.code === "string" ? data.code : undefined;
}

/**
 * The server's `message` when it sent one, the translated offline message
 * (common.offlineNotSaved) when the device is offline, otherwise `fallback`.
 * Never exposes raw JavaScript errors.
 */
export function apiErrorMessage(err: unknown, fallback: string): string {
  if (isOfflineError(err)) return translate("common.offlineNotSaved");
  if (axios.isAxiosError(err)) {
    const data: unknown = err.response?.data;
    if (isRecord(data) && typeof data.message === "string" && data.message.trim()) return data.message;
  }
  return fallback;
}
