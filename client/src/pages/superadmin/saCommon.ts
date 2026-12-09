// Shared helpers for the super admin pages and the audit log viewer (owner: C3).
// Responses are normalized defensively: every field the UI reads is narrowed from `unknown`.
import { useCallback, useEffect, useState } from "react";
import api from "../../services/api";
import { apiErrorMessage } from "../../lib/apiError";
import { useI18n } from "../../i18n/I18nProvider";
import type { AccountStatus, AuditCategory, AuditEntry, AuditSeverity, AuditTargetType, Role } from "../../types/api";

export type Dict = Record<string, unknown>;

export function isRecord(value: unknown): value is Dict {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

export function optStr(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

export function num(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function bool(value: unknown, fallback = false): boolean {
  return typeof value === "boolean" ? value : fallback;
}

export function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function strings(value: unknown): string[] {
  return list(value).filter((item): item is string => typeof item === "string" && item !== "");
}

export const ACCOUNT_STATUSES: readonly AccountStatus[] = ["active", "pending", "suspended", "rejected", "archived"];
export const AUDIT_CATEGORIES: readonly AuditCategory[] = [
  "account",
  "admin_accounts",
  "verification",
  "listing",
  "payment",
  "security",
  "settings",
  "support",
  "system",
];
export const AUDIT_TARGET_TYPES: readonly AuditTargetType[] = [
  "owner",
  "listing",
  "user",
  "payment",
  "settings",
  "session",
  "support",
  "system",
];
export const AUDIT_SEVERITIES: readonly AuditSeverity[] = ["info", "warning", "critical"];
const ROLE_VALUES: readonly Role[] = ["tenant", "owner", "admin", "superadmin"];

export function asRole(value: unknown): Role | undefined {
  return typeof value === "string" && (ROLE_VALUES as readonly string[]).includes(value) ? (value as Role) : undefined;
}

export function asStatus(value: unknown): AccountStatus {
  return typeof value === "string" && (ACCOUNT_STATUSES as readonly string[]).includes(value)
    ? (value as AccountStatus)
    : "active";
}

export function asSeverity(value: unknown): AuditSeverity {
  return typeof value === "string" && (AUDIT_SEVERITIES as readonly string[]).includes(value)
    ? (value as AuditSeverity)
    : "info";
}

function asCategory(value: unknown): AuditCategory | undefined {
  return typeof value === "string" && (AUDIT_CATEGORIES as readonly string[]).includes(value)
    ? (value as AuditCategory)
    : undefined;
}

function asTargetType(value: unknown): AuditTargetType {
  return typeof value === "string" && (AUDIT_TARGET_TYPES as readonly string[]).includes(value)
    ? (value as AuditTargetType)
    : "system";
}

export function normalizeAuditEntry(value: unknown): AuditEntry | null {
  if (!isRecord(value)) return null;
  const id = str(value._id) || str(value.id);
  if (!id) return null;
  return {
    _id: id,
    actorId: optStr(value.actorId),
    actorName: str(value.actorName),
    actorRole: optStr(value.actorRole),
    action: str(value.action),
    targetType: asTargetType(value.targetType),
    targetId: optStr(value.targetId),
    targetLabel: str(value.targetLabel),
    note: optStr(value.note),
    category: asCategory(value.category),
    severity: value.severity === undefined ? undefined : asSeverity(value.severity),
    createdAt: str(value.createdAt),
  };
}

export function normalizeAuditEntries(value: unknown): AuditEntry[] {
  return list(value)
    .map(normalizeAuditEntry)
    .filter((entry): entry is AuditEntry => entry !== null);
}

export function fullName(first?: string, last?: string): string {
  return `${first ?? ""} ${last ?? ""}`.trim();
}

/** Builds `path?a=1&b=2`, skipping empty values. */
export function withQuery(path: string, params: Record<string, string | number | boolean | undefined | null>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "" || value === false) continue;
    query.set(key, String(value));
  }
  const text = query.toString();
  return text ? `${path}?${text}` : path;
}

/** Philippine mobile number, same rule as the server (09XXXXXXXXX or +639XXXXXXXXX). */
export const PH_MOBILE = /^(09\d{9}|\+639\d{9})$/;
export const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MAX_PASSWORD_LENGTH = 72;

function randomInt(max: number): number {
  const buffer = new Uint32Array(1);
  const limit = Math.floor(0x1_0000_0000 / max) * max;
  do {
    crypto.getRandomValues(buffer);
  } while (buffer[0] >= limit);
  return buffer[0] % max;
}

/** Random temporary password with lower/upper case letters, digits and a symbol (no look-alike characters). */
export function generatePassword(length = 16): string {
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const digits = "23456789";
  const symbols = "!@#$%*?_";
  const all = lower + upper + digits + symbols;
  const pick = (set: string) => set[randomInt(set.length)];
  const chars = [pick(lower), pick(upper), pick(digits), pick(symbols)];
  while (chars.length < length) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

interface ResourceState<T> {
  key: string;
  data: T | null;
  failed: boolean;
  error: unknown;
}

export interface Resource<T> {
  data: T | null;
  loading: boolean;
  /** Translated message when the latest request failed. */
  error: string | null;
  reload: () => void;
}

/**
 * GET `url` (null = don't fetch) and normalize the answer. Keeps the previous data while a new
 * request is running so tables don't flash. `normalize` must be a stable (module-level) function.
 */
export function useResource<T>(url: string | null, normalize: (raw: unknown) => T): Resource<T> {
  const { t } = useI18n();
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState<ResourceState<T> | null>(null);
  const key = url === null ? null : `${nonce}|${url}`;

  useEffect(() => {
    if (key === null || url === null) return;
    let active = true;
    api.get<unknown>(url).then(
      (response) => {
        if (active) setState({ key, data: normalize(response.data), failed: false, error: null });
      },
      (error: unknown) => {
        if (active) setState((previous) => ({ key, data: previous?.data ?? null, failed: true, error }));
      },
    );
    return () => {
      active = false;
    };
  }, [key, url, normalize]);

  const reload = useCallback(() => setNonce((value) => value + 1), []);
  const current = state !== null && state.key === key;

  return {
    data: state?.data ?? null,
    loading: key !== null && !current,
    error: current && state.failed ? apiErrorMessage(state.error, t("superadmin.loadFailed")) : null,
    reload,
  };
}

/** `value` after it stopped changing for `delay` ms (search boxes). */
export function useDebouncedValue<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}
