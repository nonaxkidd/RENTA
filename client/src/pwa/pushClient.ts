// Web Push helpers (owner: C9). Payload-less pushes with VAPID (SPEC §1.2, §4.2):
//   GET /me/push/public-key → { configured, publicKey? }
//   POST /me/push/subscriptions { endpoint, keys: { p256dh, auth } }
//   DELETE /me/push/subscriptions { endpoint }
//   POST /me/push/test → { sent, failed }
// The service worker (public/push-sw.js) shows the notification and opens /notifications on click.
import api from "../services/api";
import { apiErrorMessage, isOfflineError } from "../lib/apiError";
import type { TranslationKey } from "../i18n/translate";

export type PushPermission = NotificationPermission | "unsupported";

/** Why push could not be turned on. Map to text with pushReasonKey() + t(). */
export type PushReason =
  | "unsupported"
  | "ios_requires_install"
  | "insecure"
  | "no_service_worker"
  | "denied"
  | "dismissed"
  | "not_configured"
  | "offline"
  | "failed";

export interface PushResult {
  ok: boolean;
  reason?: PushReason;
  /** Server message for "failed", when the server sent one. */
  message?: string;
}

export interface PushTestResult {
  sent: number;
  failed: number;
}

const SERVICE_WORKER_WAIT_MS = 10_000;

function isIOSBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const standalone = typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches;
  return standalone || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function pushSupported(): boolean {
  return typeof window !== "undefined"
    && "serviceWorker" in navigator
    && "PushManager" in window
    && "Notification" in window;
}

export function permissionState(): PushPermission {
  return typeof window !== "undefined" && "Notification" in window ? Notification.permission : "unsupported";
}

/** Reason push can't be used on this device at all (before asking for permission), or null. */
export function pushUnavailableReason(): PushReason | null {
  if (typeof window === "undefined") return "unsupported";
  if (!window.isSecureContext) return "insecure";
  if (!pushSupported()) return isIOSBrowser() && !isStandalone() ? "ios_requires_install" : "unsupported";
  if (import.meta.env.DEV) return "no_service_worker";
  if (Notification.permission === "denied") return "denied";
  return null;
}

/** i18n key (pwa namespace) explaining a reason; interpolate {name} with the platform name. */
export function pushReasonKey(reason?: string | null): TranslationKey {
  switch (reason) {
    case "unsupported":
    case "ios_requires_install":
    case "insecure":
    case "no_service_worker":
    case "denied":
    case "dismissed":
    case "not_configured":
    case "offline":
      return `pwa.push.reason.${reason}`;
    default:
      return "pwa.push.reason.failed";
  }
}

/** The active service worker registration, or null (none in dev: main.tsx unregisters workers). */
async function getActiveRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!pushSupported() || import.meta.env.DEV) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) return null;
  if (registration.active) return registration;
  // Installing/waiting on first load: `ready` resolves once a worker activates (never, if none does).
  return Promise.race([
    navigator.serviceWorker.ready.then((ready) => (ready.active ? ready : null)),
    new Promise<null>((resolve) => window.setTimeout(() => resolve(null), SERVICE_WORKER_WAIT_MS)),
  ]);
}

/** Base64url (VAPID public key) → bytes for PushManager.subscribe. */
function urlBase64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = `${value}${"=".repeat((4 - (value.length % 4)) % 4)}`.replace(/-/g, "+").replace(/_/g, "/");
  const binary = window.atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function sameKey(current: ArrayBuffer | null | undefined, expected: Uint8Array): boolean {
  if (!current) return false;
  const bytes = new Uint8Array(current);
  if (bytes.length !== expected.length) return false;
  return bytes.every((byte, index) => byte === expected[index]);
}

function readPublicKey(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const { configured, publicKey } = data as { configured?: unknown; publicKey?: unknown };
  return configured === true && typeof publicKey === "string" && publicKey.length > 0 ? publicKey : null;
}

function failure(err: unknown): PushResult {
  if (isOfflineError(err)) return { ok: false, reason: "offline" };
  const message = apiErrorMessage(err, "");
  return message ? { ok: false, reason: "failed", message } : { ok: false, reason: "failed" };
}

/** True when this browser currently holds a push subscription for RENTA. */
export async function isPushSubscribed(): Promise<boolean> {
  try {
    const registration = pushSupported() && !import.meta.env.DEV ? await navigator.serviceWorker.getRegistration() : undefined;
    return Boolean(registration && (await registration.pushManager.getSubscription()));
  } catch {
    return false;
  }
}

/**
 * Asks for notification permission (call from a click handler), subscribes this browser and
 * registers the subscription with the server. Never throws.
 */
export async function subscribePush(): Promise<PushResult> {
  const unavailable = pushUnavailableReason();
  if (unavailable) return { ok: false, reason: unavailable };
  if (typeof navigator !== "undefined" && navigator.onLine === false) return { ok: false, reason: "offline" };

  try {
    // Ask first, while the click's user activation is still valid (Safari requires it).
    const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (permission === "denied") return { ok: false, reason: "denied" };
    if (permission !== "granted") return { ok: false, reason: "dismissed" };

    const registration = await getActiveRegistration();
    if (!registration) return { ok: false, reason: "no_service_worker" };

    let publicKey: string | null;
    try {
      const { data } = await api.get<unknown>("/me/push/public-key");
      publicKey = readPublicKey(data);
    } catch (err) {
      return failure(err);
    }
    if (!publicKey) return { ok: false, reason: "not_configured" };

    const applicationServerKey = urlBase64ToBytes(publicKey);
    let subscription = await registration.pushManager.getSubscription();
    if (subscription && !sameKey(subscription.options.applicationServerKey, applicationServerKey)) {
      // Subscribed with an old server key: replace it.
      await subscription.unsubscribe().catch(() => false);
      subscription = null;
    }
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
    }

    const json = subscription.toJSON();
    const p256dh = json.keys?.p256dh;
    const auth = json.keys?.auth;
    if (!json.endpoint || !p256dh || !auth) {
      await subscription.unsubscribe().catch(() => false);
      return { ok: false, reason: "failed" };
    }

    try {
      await api.post("/me/push/subscriptions", { endpoint: json.endpoint, keys: { p256dh, auth } });
    } catch (err) {
      // The server doesn't know this subscription, so don't keep it in the browser either.
      await subscription.unsubscribe().catch(() => false);
      return failure(err);
    }
    return { ok: true };
  } catch (err) {
    if (err instanceof DOMException && err.name === "NotAllowedError") return { ok: false, reason: "denied" };
    return failure(err);
  }
}

/**
 * Removes this browser's subscription from the server (best effort) and from the browser.
 * Never throws.
 */
export async function unsubscribePush(): Promise<void> {
  try {
    const registration = pushSupported() && !import.meta.env.DEV ? await navigator.serviceWorker.getRegistration() : undefined;
    const subscription = registration ? await registration.pushManager.getSubscription() : null;
    if (!subscription) return;
    try {
      await api.delete("/me/push/subscriptions", { data: { endpoint: subscription.endpoint } });
    } catch {
      // Unsubscribing in the browser below invalidates the endpoint; the server drops it on its next push (410).
    }
    await subscription.unsubscribe();
  } catch {
    // Nothing else to do.
  }
}

/**
 * Browser-only unsubscribe for when the session is already gone (sign-out, session ended):
 * the endpoint becomes invalid and the server removes it when its next push gets 404/410.
 */
export async function unsubscribePushLocally(): Promise<void> {
  try {
    const registration = pushSupported() && !import.meta.env.DEV ? await navigator.serviceWorker.getRegistration() : undefined;
    const subscription = registration ? await registration.pushManager.getSubscription() : null;
    if (subscription) await subscription.unsubscribe();
  } catch {
    // Best effort.
  }
}

/** Sends a test push to the signed-in user's subscriptions. Throws on API errors (use apiErrorMessage). */
export async function sendTestPush(): Promise<PushTestResult> {
  const { data } = await api.post<unknown>("/me/push/test");
  const result = data && typeof data === "object" ? (data as { sent?: unknown; failed?: unknown }) : {};
  return {
    sent: typeof result.sent === "number" ? result.sent : 0,
    failed: typeof result.failed === "number" ? result.failed : 0,
  };
}
