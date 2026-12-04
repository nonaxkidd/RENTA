import { createHash, timingSafeEqual } from "crypto";
import { Router } from "express";
import { runMaintenanceOnce } from "../services/maintenance";

// Internal endpoints for the platform, not for users (SPEC §10). Vercel Cron calls the maintenance route
// daily and sends "Authorization: Bearer <CRON_SECRET>" by itself when the CRON_SECRET variable is set.

const router = Router();

/** Constant-time check of an "Authorization: Bearer <secret>" header (hashing first evens out the lengths). */
export function bearerMatches(header: string | undefined, secret: string): boolean {
  const match = /^Bearer\s+(.+)$/i.exec(header?.trim() ?? "");
  if (!match) return false;
  const given = createHash("sha256").update(match[1].trim()).digest();
  const expected = createHash("sha256").update(secret).digest();
  return timingSafeEqual(given, expected);
}

router.get("/cron/maintenance", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    return res.status(503).json({ message: "Maintenance is not configured: set CRON_SECRET.", code: "CRON_NOT_CONFIGURED" });
  }
  if (!bearerMatches(req.get("authorization"), secret)) {
    return res.status(401).json({ message: "Not authorized.", code: "UNAUTHORIZED" });
  }
  try {
    const startedAt = new Date();
    const result = await runMaintenanceOnce(startedAt);
    console.log("Maintenance run finished:", JSON.stringify(result));
    res.json({ ok: true, ranAt: startedAt.toISOString(), result });
  } catch (error) {
    console.error("Maintenance run failed:", error);
    res.status(500).json({ message: "Maintenance failed. Check the server logs." });
  }
});

export default router;
