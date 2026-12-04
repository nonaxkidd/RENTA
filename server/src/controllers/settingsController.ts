// Owner in Phase B: S3. GET /settings/public is complete; the super admin settings endpoints live in superadminController.
import { Request, Response } from "express";
import { getPlatformSettings, toPublicPlatformSettings } from "../services/platformSettings";
import { isPushConfigured } from "../services/webPush";
import { isMailConfigured } from "../services/mailer";
import { effectiveUploadLimits } from "../utils/files";

/** GET /api/v1/settings/public (no auth) → PublicPlatformSettings (SPEC §5.2). */
export async function getPublicSettings(_req: Request, res: Response) {
  try {
    const settings = await getPlatformSettings();
    res.set("Cache-Control", "no-cache");
    res.json(
      toPublicPlatformSettings(settings, {
        pushConfigured: isPushConfigured(),
        emailConfigured: isMailConfigured(),
        effectiveUploads: effectiveUploadLimits(settings.uploads),
      })
    );
  } catch (error) {
    console.error("Failed to load public settings:", error);
    res.status(500).json({ message: "Failed to load settings." });
  }
}
