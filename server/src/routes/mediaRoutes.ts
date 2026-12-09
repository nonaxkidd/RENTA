import { Router, type Request, type Response } from "express";
import {
  AVATAR_DIR,
  LISTING_DIR,
  findStoredFile,
  imageMimeForName,
  isAvatarName,
  isListingMediaName,
  openStoredFile,
  type StorageBucket,
} from "../utils/files";

// Public media (SPEC §10): listing photos / 360° photos and avatars. Names are random and never reused,
// so responses are cached for a year. Disk is tried first (local storage), then MongoDB GridFS
// (FILE_STORAGE=mongo, e.g. on Vercel). Encrypted owner documents never get a route here.

const router = Router();

const IMMUTABLE = "public, max-age=31536000, immutable";

function notFound(res: Response) {
  res.status(404).json({ message: "File not found." });
}

function serveMedia(dir: string, bucket: StorageBucket, isValidName: (name: unknown) => name is string, excludeKind?: string) {
  return (req: Request, res: Response) => {
    const name = req.params.name;
    if (!isValidName(name)) return notFound(res);
    const contentType = imageMimeForName(name);

    res.sendFile(
      name,
      { root: dir, dotfiles: "deny", maxAge: 31536000 * 1000, immutable: true, headers: { "Content-Type": contentType, "X-Content-Type-Options": "nosniff" } },
      (diskError) => {
        if (!diskError || res.headersSent) return;
        void serveFromGridFs(req, res, bucket, name, contentType, excludeKind);
      }
    );
  };
}

async function serveFromGridFs(req: Request, res: Response, bucket: StorageBucket, name: string, contentType: string, excludeKind?: string) {
  try {
    const file = await findStoredFile(bucket, name, excludeKind);
    if (!file) return notFound(res);
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Length", String(file.length));
    res.setHeader("Cache-Control", IMMUTABLE);
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    const stream = openStoredFile(bucket, file);
    stream.on("error", (error) => {
      console.error("Failed to stream media:", error);
      if (!res.headersSent) notFound(res);
      else res.destroy();
    });
    stream.pipe(res);
  } catch (error) {
    console.error("Failed to load media:", error);
    if (!res.headersSent) res.status(500).json({ message: "Failed to load the file." });
  }
}

router.get("/listings/:name", serveMedia(LISTING_DIR, "listing_media", isListingMediaName, "tourCapture"));
router.get("/avatars/:name", serveMedia(AVATAR_DIR, "avatars", isAvatarName));

export default router;
