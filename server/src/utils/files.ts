import { randomBytes } from "crypto";
import fs from "fs";
import path from "path";
import type { RequestHandler, Response } from "express";
import mongoose from "mongoose";
import multer from "multer";
import { decryptBuffer, encryptBuffer } from "./cryptoDocs";
import { AVATAR_KEY_PATTERN } from "../models/User";
import { DEFAULT_PLATFORM_SETTINGS, getPlatformSettings, type UploadSettings } from "../services/platformSettings";

export const PRIVATE_DIR = path.resolve(__dirname, "../../storage/private-docs");
export const LISTING_DIR = path.resolve(__dirname, "../../storage/public-listings");
export const CAPTURE_DIR = path.resolve(__dirname, "../../storage/tour-captures");
export const AVATAR_DIR = path.resolve(__dirname, "../../storage/avatars");

export type ImageMime = "image/jpeg" | "image/png" | "image/webp";

/* ---------- Legacy fixed-limit uploaders (still used by the current routes; Phase B switches them) ---------- */

export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 2 },
});

export const uploadPanorama = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
});

export const uploadTourCaptures = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 12 },
});

/* ---------- Settings-driven uploaders ---------- */

/** Which platform setting (settings.uploads) limits each kind of upload. */
export type UploadKind = "document" | "listingPhoto" | "panorama" | "tourCapture" | "avatar";

export const UPLOAD_SETTING_KEYS: Record<UploadKind, keyof UploadSettings> = {
  document: "documentMaxMB",
  listingPhoto: "listingPhotoMaxMB",
  panorama: "panoramaMaxMB",
  tourCapture: "tourCaptureMaxMB",
  avatar: "avatarMaxMB",
};

/** The owner verification upload fields (one file each). */
export const DOCUMENT_UPLOAD_FIELDS: readonly multer.Field[] = [
  { name: "idDocument", maxCount: 1 },
  { name: "authorityDocument", maxCount: 1 },
];

/** UPLOAD_HARD_CAP_MB when it is a positive number (set to 4 on Vercel, whose request limit is 4.5 MB), else null. */
export function uploadHardCapMB(): number | null {
  const cap = Number(process.env.UPLOAD_HARD_CAP_MB);
  return Number.isFinite(cap) && cap > 0 ? cap : null;
}

/** Upload limits after the UPLOAD_HARD_CAP_MB clamp: min(setting, cap) for every key (SPEC §10, §12). */
export function effectiveUploadLimits(uploads: UploadSettings): UploadSettings {
  const cap = uploadHardCapMB();
  const result = { ...uploads };
  if (cap === null) return result;
  for (const key of Object.keys(result) as (keyof UploadSettings)[]) {
    result[key] = Math.min(result[key], cap);
  }
  return result;
}

/** The effective size limit (MB) for one kind of upload right now. */
export async function uploadLimitMB(kind: UploadKind): Promise<number> {
  const settings = await getPlatformSettings();
  return effectiveUploadLimits(settings.uploads)[UPLOAD_SETTING_KEYS[kind]];
}

/** Optional custom texts, e.g. to keep a route's existing wording. Both receive the effective MB limit. */
export interface UploadErrorMessages {
  /** For files over the limit (code FILE_TOO_LARGE). */
  tooLarge?: (maxMB: number) => string;
  /** For every other upload error (code INVALID_UPLOAD). */
  invalid?: (maxMB: number) => string;
}

function formatMB(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace(/\.0$/, "");
}

function sendUploadError(res: Response, error: unknown, maxMB: number, maxFiles: number, messages?: UploadErrorMessages) {
  if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
    return res.status(400).json({
      message: messages?.tooLarge?.(maxMB) ?? `Each file must be at most ${formatMB(maxMB)} MB.`,
      code: "FILE_TOO_LARGE",
    });
  }
  let fallback = "The upload could not be read. Check the files and try again.";
  if (error instanceof multer.MulterError && (error.code === "LIMIT_FILE_COUNT" || error.code === "LIMIT_UNEXPECTED_FILE")) {
    fallback = `Send at most ${maxFiles} file${maxFiles === 1 ? "" : "s"}, in the expected field${maxFiles === 1 ? "" : "s"}.`;
  } else if (!(error instanceof multer.MulterError)) {
    console.error("Upload failed:", error);
  }
  return res.status(400).json({ message: messages?.invalid?.(maxMB) ?? fallback, code: "INVALID_UPLOAD" });
}

/**
 * Builds the multer middleware per request so the limit follows the current settings
 * (settings.uploads, clamped by UPLOAD_HARD_CAP_MB). Multer errors become JSON 400s instead of 500s.
 */
function settingsUpload(
  kind: UploadKind,
  maxFiles: number,
  attach: (instance: multer.Multer) => RequestHandler,
  messages?: UploadErrorMessages
): RequestHandler {
  return async (req, res, next) => {
    let maxMB: number;
    try {
      maxMB = await uploadLimitMB(kind);
    } catch {
      maxMB = effectiveUploadLimits(DEFAULT_PLATFORM_SETTINGS.uploads)[UPLOAD_SETTING_KEYS[kind]];
    }
    const instance = multer({
      storage: multer.memoryStorage(),
      limits: { fileSize: Math.floor(maxMB * 1024 * 1024), files: maxFiles },
    });
    attach(instance)(req, res, (error?: unknown) => {
      if (error) {
        sendUploadError(res, error, maxMB, maxFiles, messages);
        return;
      }
      next();
    });
  };
}

/** One file in `field` → req.file. */
export function uploadSingle(kind: UploadKind, field: string, messages?: UploadErrorMessages): RequestHandler {
  return settingsUpload(kind, 1, (instance) => instance.single(field), messages);
}

/** Up to `maxCount` files in `field` → req.files (array). */
export function uploadArray(kind: UploadKind, field: string, maxCount: number, messages?: UploadErrorMessages): RequestHandler {
  return settingsUpload(kind, maxCount, (instance) => instance.array(field, maxCount), messages);
}

/** Several named fields → req.files (record of arrays). Every file uses `kind`'s limit. */
export function uploadFields(kind: UploadKind, fields: readonly multer.Field[], messages?: UploadErrorMessages): RequestHandler {
  const maxFiles = fields.reduce((total, field) => total + (field.maxCount ?? 1), 0);
  return settingsUpload(kind, maxFiles, (instance) => instance.fields([...fields]), messages);
}

/** Owner verification documents (idDocument + authorityDocument by default), limited by settings.uploads.documentMaxMB. */
export function uploadDocumentFields(
  fields: readonly multer.Field[] = DOCUMENT_UPLOAD_FIELDS,
  messages?: UploadErrorMessages
): RequestHandler {
  return uploadFields("document", fields, messages);
}

/* ---------- File type sniffing ---------- */

export function sniffFile(buffer: Buffer): "image/jpeg" | "image/png" | "image/webp" | "application/pdf" | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return "image/png";
  if (buffer.length >= 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (buffer.length >= 5 && buffer.toString("ascii", 0, 5) === "%PDF-") return "application/pdf";
  return null;
}

function imageExtension(mime: ImageMime): "jpg" | "png" | "webp" {
  return mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
}

/** Content type for a stored image name (`.jpg`, `.png` or `.webp`). */
export function imageMimeForName(name: string): ImageMime {
  return name.endsWith(".png") ? "image/png" : name.endsWith(".webp") ? "image/webp" : "image/jpeg";
}

/* ---------- Storage driver (SPEC §10) ---------- */

/**
 * Where new files go. `disk` (default locally) writes under server/storage like before. `mongo` (default when
 * VERCEL is set, whose file system is read-only) writes to MongoDB GridFS. Reads and deletes try both, so
 * files saved under the other driver keep working after a switch.
 */
export type FileStorageDriver = "disk" | "mongo";

export function fileStorageDriver(): FileStorageDriver {
  const value = process.env.FILE_STORAGE?.trim().toLowerCase();
  if (value === "disk" || value === "mongo") return value;
  return process.env.VERCEL ? "mongo" : "disk";
}

/** GridFS bucket names. Tour captures share listing_media but are tagged so the media route never serves them. */
export type StorageBucket = "private_docs" | "listing_media" | "avatars";

const ENCRYPTED_DOC_NAME = /^[a-f0-9]{32}$/;
const LISTING_MEDIA_NAME = /^[a-f0-9]{32}\.(jpg|png|webp)$/;
const TOUR_CAPTURE_NAME = /^[a-f0-9]{32}\.jpg$/;

/** True for names saveListingPhoto creates (`<32 hex>.<jpg|png|webp>`). */
export function isListingMediaName(name: unknown): name is string {
  return typeof name === "string" && LISTING_MEDIA_NAME.test(name);
}

type MongoDb = NonNullable<typeof mongoose.connection.db>;
const bucketCache = new WeakMap<MongoDb, Map<StorageBucket, mongoose.mongo.GridFSBucket>>();

/** The GridFS bucket on the current connection, or null when the database is not connected. */
function gridBucket(name: StorageBucket): mongoose.mongo.GridFSBucket | null {
  const db = mongoose.connection.db;
  if (!db || mongoose.connection.readyState !== 1) return null;
  let buckets = bucketCache.get(db);
  if (!buckets) {
    buckets = new Map();
    bucketCache.set(db, buckets);
  }
  let bucket = buckets.get(name);
  if (!bucket) {
    bucket = new mongoose.mongo.GridFSBucket(db, { bucketName: name });
    buckets.set(name, bucket);
  }
  return bucket;
}

function requireBucket(name: StorageBucket): mongoose.mongo.GridFSBucket {
  const bucket = gridBucket(name);
  if (!bucket) throw new Error("The database is not connected, so the file could not be stored.");
  return bucket;
}

async function gridSave(
  bucketName: StorageBucket,
  filename: string,
  buffer: Buffer,
  contentType: string,
  kind: string
): Promise<void> {
  const bucket = requireBucket(bucketName);
  await new Promise<void>((resolve, reject) => {
    const upload = bucket.openUploadStream(filename, { metadata: { contentType, kind } });
    upload.once("error", reject);
    upload.once("finish", () => resolve());
    upload.end(buffer);
  });
}

/** Newest GridFS file with this name (optionally excluding a metadata.kind), or null. */
export async function findStoredFile(
  bucketName: StorageBucket,
  filename: string,
  excludeKind?: string
): Promise<mongoose.mongo.GridFSFile | null> {
  const bucket = gridBucket(bucketName);
  if (!bucket) return null;
  const filter: Record<string, unknown> = { filename };
  if (excludeKind) filter["metadata.kind"] = { $ne: excludeKind };
  return bucket.find(filter).sort({ uploadDate: -1 }).limit(1).next();
}

/** Streams a GridFS file found with findStoredFile. */
export function openStoredFile(bucketName: StorageBucket, file: mongoose.mongo.GridFSFile): NodeJS.ReadableStream {
  return requireBucket(bucketName).openDownloadStream(file._id);
}

async function gridRead(bucketName: StorageBucket, filename: string): Promise<Buffer | null> {
  const file = await findStoredFile(bucketName, filename);
  if (!file) return null;
  const chunks: Buffer[] = [];
  for await (const chunk of requireBucket(bucketName).openDownloadStream(file._id)) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
  }
  return Buffer.concat(chunks);
}

async function gridDelete(bucketName: StorageBucket, filename: string): Promise<void> {
  const bucket = gridBucket(bucketName);
  if (!bucket) return;
  const files = await bucket.find({ filename }, { projection: { _id: 1 } }).toArray();
  for (const file of files) {
    try {
      await bucket.delete(file._id);
    } catch (error) {
      // Already gone (e.g. a parallel delete) is fine; anything else is worth a log line.
      if (!/not found/i.test(String((error as Error)?.message))) console.error("GridFS delete failed:", error);
    }
  }
}

async function diskSave(dir: string, name: string, data: Buffer): Promise<void> {
  await fs.promises.mkdir(dir, { recursive: true });
  await fs.promises.writeFile(path.join(dir, name), data);
}

/** Reads a disk file; null when it does not exist. */
async function diskRead(dir: string, name: string): Promise<Buffer | null> {
  try {
    return await fs.promises.readFile(path.join(dir, name));
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return null;
    throw error;
  }
}

async function diskDelete(dir: string, name: string): Promise<void> {
  await fs.promises.rm(path.join(dir, name), { force: true });
}

/** Saves with the active driver. */
async function storeFile(dir: string, bucket: StorageBucket, name: string, data: Buffer, contentType: string, kind: string) {
  if (fileStorageDriver() === "mongo") await gridSave(bucket, name, data, contentType, kind);
  else await diskSave(dir, name, data);
}

/** Deletes from disk and GridFS (whichever holds the file). */
async function removeFile(dir: string, bucket: StorageBucket, name: string) {
  await diskDelete(dir, name);
  await gridDelete(bucket, name);
}

/* ---------- Encrypted owner documents (never served by a public route) ---------- */

export async function saveEncryptedDoc(buffer: Buffer): Promise<string> {
  const name = randomBytes(16).toString("hex");
  await storeFile(PRIVATE_DIR, "private_docs", name, encryptBuffer(buffer), "application/octet-stream", "document");
  return name;
}

/** Decrypted bytes. Throws an error with code ENOENT when neither disk nor GridFS has the file. */
export async function readEncryptedDoc(name: string): Promise<Buffer> {
  if (!ENCRYPTED_DOC_NAME.test(name)) {
    throw new Error("Invalid file.");
  }
  const stored = (await diskRead(PRIVATE_DIR, name)) ?? (await gridRead("private_docs", name));
  if (!stored) {
    throw Object.assign(new Error("Document file not found."), { code: "ENOENT" });
  }
  return decryptBuffer(stored);
}

/** Deletes an encrypted document from disk and GridFS (used by the purge on owner approval). */
export async function deleteEncryptedDoc(name: string) {
  if (!ENCRYPTED_DOC_NAME.test(name)) return;
  await removeFile(PRIVATE_DIR, "private_docs", name);
}

/* ---------- Tour captures ---------- */

export async function saveTourCapture(buffer: Buffer): Promise<string> {
  const name = `${randomBytes(16).toString("hex")}.jpg`;
  await storeFile(CAPTURE_DIR, "listing_media", name, buffer, "image/jpeg", "tourCapture");
  return name;
}

export async function deleteTourCapture(name: string) {
  if (!TOUR_CAPTURE_NAME.test(name)) return;
  await removeFile(CAPTURE_DIR, "listing_media", name);
}

/* ---------- Listing photos (served at /api/v1/media/listings/<name>) ---------- */

export async function saveListingPhoto(buffer: Buffer, mime: "image/jpeg" | "image/png" | "image/webp"): Promise<string> {
  const name = `${randomBytes(16).toString("hex")}.${imageExtension(mime)}`;
  await storeFile(LISTING_DIR, "listing_media", name, buffer, mime, "listing");
  return name;
}

/* ---------- Avatars (served at /api/v1/media/avatars/<name>) ---------- */

export function isAvatarName(name: unknown): name is string {
  return typeof name === "string" && AVATAR_KEY_PATTERN.test(name);
}

/** Stores a profile photo; resolves the new file name (`<32 hex>.<jpg|png|webp>`) to save as user.avatarKey. */
export async function saveAvatar(buffer: Buffer, mime: ImageMime): Promise<string> {
  const name = `${randomBytes(16).toString("hex")}.${imageExtension(mime)}`;
  await storeFile(AVATAR_DIR, "avatars", name, buffer, mime, "avatar");
  return name;
}

/** Deletes a profile photo from disk and GridFS. Ignores names that are not avatar file names. */
export async function deleteAvatar(name: string): Promise<void> {
  if (!isAvatarName(name)) return;
  await removeFile(AVATAR_DIR, "avatars", name);
}
