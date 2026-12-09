import type { Request } from "express";

/** Client IP as Express sees it (honors the app's "trust proxy" setting). IPv4-mapped IPv6 is shown as IPv4. */
export function clientIp(req: Request): string | undefined {
  const raw = req.ip || req.socket?.remoteAddress;
  if (!raw) return undefined;
  return raw.replace(/^::ffff:/, "").slice(0, 100);
}

/** The request's User-Agent header, trimmed to 300 characters (the length every model stores). */
export function clientUserAgent(req: Request): string | undefined {
  const value = req.get("user-agent")?.trim();
  return value ? value.slice(0, 300) : undefined;
}
