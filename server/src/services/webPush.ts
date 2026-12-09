// Payload-less Web Push with VAPID (RFC 8030 + RFC 8292), using Node's crypto and global fetch only.
// Env: VAPID_PUBLIC_KEY (65-byte uncompressed P-256 point, base64url), VAPID_PRIVATE_KEY (32-byte
// scalar, base64url), VAPID_SUBJECT ("mailto:you@example.com" or an https URL).
// Generate a key pair with `npm run vapid:generate`.
import { createECDH, createPrivateKey, sign, type KeyObject } from "crypto";
import mongoose from "mongoose";
import { PushSubscription } from "../models/PushSubscription";

export type PushResult = "ok" | "gone" | "error";

/** What sendPush needs. A PushSubscription document satisfies this (pushes are payload-less). */
export interface PushTarget {
  endpoint: string;
}

interface VapidConfig {
  /** Canonical base64url of the 65-byte public key (used for `k=` and by browsers). */
  publicKey: string;
  subject: string;
  privateKey: KeyObject;
}

/** Validated config for the current env values (re-checked only when the env values change). */
let cache: { signature: string; config: VapidConfig | null } | undefined;

const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

function decodeBase64Url(value: string): Buffer | null {
  const normalized = value.trim().replace(/\+/g, "-").replace(/\//g, "_");
  if (!normalized || !BASE64URL.test(normalized)) return null;
  return Buffer.from(normalized.replace(/=+$/, ""), "base64url");
}

function isValidSubject(subject: string): boolean {
  if (/^mailto:[^@\s]+@[^@\s]+\.[^@\s]+$/i.test(subject)) return true;
  try {
    return new URL(subject).protocol === "https:";
  } catch {
    return false;
  }
}

/** Parses the env values. Returns the config, or the reason it is unusable ("" = not set at all). */
function parseVapidEnv(rawPublic: string, rawPrivate: string, rawSubject: string): VapidConfig | string {
  if (!rawPublic && !rawPrivate && !rawSubject) return "";
  const missing = [
    !rawPublic && "VAPID_PUBLIC_KEY",
    !rawPrivate && "VAPID_PRIVATE_KEY",
    !rawSubject && "VAPID_SUBJECT",
  ].filter(Boolean);
  if (missing.length) return `${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} not set.`;

  const publicBytes = decodeBase64Url(rawPublic);
  if (!publicBytes || publicBytes.length !== 65 || publicBytes[0] !== 0x04) {
    return "VAPID_PUBLIC_KEY must be the base64url encoding of a 65-byte uncompressed P-256 public key.";
  }
  const privateBytes = decodeBase64Url(rawPrivate);
  if (!privateBytes || privateBytes.length === 0 || privateBytes.length > 32) {
    return "VAPID_PRIVATE_KEY must be the base64url encoding of a 32-byte P-256 private key.";
  }
  const d = Buffer.concat([Buffer.alloc(32 - privateBytes.length), privateBytes]);
  if (!isValidSubject(rawSubject)) {
    return 'VAPID_SUBJECT must be "mailto:<email>" or an https:// URL.';
  }

  try {
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(d);
    if (!ecdh.getPublicKey().equals(publicBytes)) {
      return "VAPID_PRIVATE_KEY does not belong to VAPID_PUBLIC_KEY (generate both with npm run vapid:generate).";
    }
    const privateKey = createPrivateKey({
      key: {
        kty: "EC",
        crv: "P-256",
        d: d.toString("base64url"),
        x: publicBytes.subarray(1, 33).toString("base64url"),
        y: publicBytes.subarray(33, 65).toString("base64url"),
      },
      format: "jwk",
    });
    return { publicKey: publicBytes.toString("base64url"), subject: rawSubject, privateKey };
  } catch {
    return "VAPID_PRIVATE_KEY is not a valid P-256 private key.";
  }
}

function vapidConfig(): VapidConfig | null {
  const rawPublic = (process.env.VAPID_PUBLIC_KEY ?? "").trim();
  const rawPrivate = (process.env.VAPID_PRIVATE_KEY ?? "").trim();
  const rawSubject = (process.env.VAPID_SUBJECT ?? "").trim();
  const signature = `${rawPublic}\n${rawPrivate}\n${rawSubject}`;
  if (cache && cache.signature === signature) return cache.config;

  const parsed = parseVapidEnv(rawPublic, rawPrivate, rawSubject);
  if (typeof parsed === "string") {
    // One warning per distinct (bad) configuration; nothing when push is simply not set up.
    if (parsed) console.warn(`[web push] Push notifications are disabled: ${parsed}`);
    cache = { signature, config: null };
    return null;
  }
  cache = { signature, config: parsed };
  return parsed;
}

/** True when VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT are set and valid. */
export function isPushConfigured(): boolean {
  return vapidConfig() !== null;
}

/** The VAPID public key (base64url) for the browser's pushManager.subscribe, when configured. */
export function getVapidPublicKey(): string | undefined {
  return vapidConfig()?.publicKey;
}

/**
 * Hosts of the browser push services (Chrome/Edge-Chromium/Opera/Samsung/Brave → FCM, Firefox → Mozilla,
 * Edge legacy/Windows → WNS, Safari → Apple). Only these are contacted, so a crafted "endpoint" can't make
 * the server send requests to arbitrary or internal hosts.
 */
const PUSH_SERVICE_HOST_SUFFIXES = [
  "fcm.googleapis.com",
  "android.googleapis.com",
  "push.services.mozilla.com",
  "notify.windows.com",
  "push.apple.com",
];

/** True for an https URL on a known browser push service (default port). */
export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.port || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_SERVICE_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}

/** RFC 8292 VAPID JWT (ES256) for one push service origin. */
function vapidJwt(config: VapidConfig, audience: string): string {
  const header = Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({ aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: config.subject })
  ).toString("base64url");
  const unsigned = `${header}.${payload}`;
  const signature = sign("sha256", Buffer.from(unsigned), { key: config.privateKey, dsaEncoding: "ieee-p1363" });
  return `${unsigned}.${signature.toString("base64url")}`;
}

const PUSH_TIMEOUT_MS = 10_000;

/** Sends one payload-less push. "gone" (404/410) means the caller should delete the subscription. */
export async function sendPush(sub: PushTarget): Promise<PushResult> {
  const config = vapidConfig();
  if (!config || !sub?.endpoint || !isAllowedPushEndpoint(sub.endpoint)) return "error";
  try {
    const audience = new URL(sub.endpoint).origin;
    const response = await fetch(sub.endpoint, {
      method: "POST",
      headers: {
        TTL: "86400",
        Urgency: "normal",
        Authorization: `vapid t=${vapidJwt(config, audience)}, k=${config.publicKey}`,
      },
      signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
    });
    if (response.status === 404 || response.status === 410) return "gone";
    if (response.ok) return "ok";
    const detail = (await response.text().catch(() => "")).slice(0, 200);
    console.warn(`[web push] ${audience} answered ${response.status}${detail ? `: ${detail}` : ""}`);
    return "error";
  } catch (error) {
    console.warn("[web push] Send failed:", error instanceof Error ? error.message : error);
    return "error";
  }
}

export interface PushToUserResult {
  sent: number;
  failed: number;
  /** Subscriptions deleted because the push service said they are gone (counted in `failed`). */
  removed: number;
}

/**
 * Pushes to every subscription of a user: deletes the ones the push service reports gone and stamps
 * lastUsedAt on the delivered ones. Never throws. Callers check isPushConfigured() and preferences first.
 */
export async function sendPushToUser(userId: string | mongoose.Types.ObjectId): Promise<PushToUserResult> {
  const result: PushToUserResult = { sent: 0, failed: 0, removed: 0 };
  if (!mongoose.isValidObjectId(userId) || !isPushConfigured()) return result;
  try {
    const subscriptions = await PushSubscription.find({ userId }).select("endpoint").limit(20).lean();
    const outcomes = await Promise.all(subscriptions.map((sub) => sendPush(sub)));
    const gone: mongoose.Types.ObjectId[] = [];
    const delivered: mongoose.Types.ObjectId[] = [];
    outcomes.forEach((outcome, index) => {
      if (outcome === "ok") delivered.push(subscriptions[index]._id);
      else if (outcome === "gone") gone.push(subscriptions[index]._id);
    });
    result.sent = delivered.length;
    result.failed = subscriptions.length - delivered.length;
    if (gone.length) result.removed = (await PushSubscription.deleteMany({ _id: { $in: gone } })).deletedCount ?? 0;
    if (delivered.length) await PushSubscription.updateMany({ _id: { $in: delivered } }, { $set: { lastUsedAt: new Date() } });
  } catch (error) {
    console.error("[web push] Failed to push to a user:", error);
  }
  return result;
}
