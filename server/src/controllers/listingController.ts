import { Request, Response } from "express";
import { AuditLog } from "../models/AuditLog";
import { Listing } from "../models/Listing";
import { Payment } from "../models/Payment";
import { Reservation } from "../models/Reservation";
import { User } from "../models/User";
import { geocodeInCalapan } from "../utils/geocode";
import { isSafeHttpUrl } from "../utils/httpUrl";
import { CALAPAN_BARANGAYS, canonicalBarangay, isInsideCalapan } from "../data/calapanBarangays";
import { saveListingPhoto, sniffFile } from "../utils/files";
import { publishedTour } from "./tourController";
import { imageSize } from "../utils/imageSize";
import { requireObjectId } from "../utils/params";
import { notify } from "../services/notify";
import { runWithTransaction } from "../utils/dbTransaction";

function pinMovedFar(fromLat: number, fromLng: number, toLat: number, toLng: number) {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(toLat - fromLat);
  const dLng = rad(toLng - fromLng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(fromLat)) * Math.cos(rad(toLat)) * Math.sin(dLng / 2) ** 2;
  const km = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return km > 1;
}

function priceNeedsReview(current: number, next: number) {
  if (!Number.isFinite(next) || next <= 0) return true;
  if (!Number.isFinite(current) || current <= 0) return true;
  return Math.abs(next - current) / current > 0.5;
}

function readCoordinate(value: unknown): number | null {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

function readPanoramas(value: unknown): { ok: true; items: { label: string; url: string }[] } | { ok: false; message: string } {
  if (value === undefined || value === null) return { ok: true, items: [] };
  if (!Array.isArray(value)) return { ok: false, message: "360° photos must be a list." };
  if (value.length > 5) return { ok: false, message: "A listing can have at most 5 360° photos." };
  const items = [];
  for (const entry of value) {
    const label = entry && typeof entry === "object" ? String((entry as { label?: unknown }).label ?? "").trim() : "";
    const url = entry && typeof entry === "object" ? (entry as { url?: unknown }).url : "";
    if (!label || label.length > 40 || !isSafeHttpUrl(url)) {
      return { ok: false, message: "Each 360° photo needs a room name and an http(s) link." };
    }
    items.push({ label, url });
  }
  return { ok: true, items };
}

function readPanoramaUrl(value: unknown): { ok: true; url: string } | { ok: false } {
  if (value === undefined || value === null || value === "") return { ok: true, url: "" };
  if (!isSafeHttpUrl(value)) return { ok: false };
  return { ok: true, url: value };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function activeOwnerIds() {
  const owners = await User.find({ status: "active" }).select("_id");
  return owners.map((owner) => owner._id);
}

export async function uploadListingPhoto(req: Request, res: Response) {
  try {
    const file = req.file;
    if (!file) return res.status(400).json({ message: "Choose a photo to upload." });
    const mime = sniffFile(file.buffer);
    if (mime !== "image/jpeg" && mime !== "image/png" && mime !== "image/webp") {
      return res.status(400).json({ message: "Photos must be JPEG, PNG, or WebP." });
    }
    const name = await saveListingPhoto(file.buffer, mime);
    const base = `${req.protocol}://${req.get("host")}`;
    res.status(201).json({ imageUrl: `${base}/api/v1/media/listings/${name}` });
  } catch (error) {
    console.error("Failed to store listing photo:", error);
    res.status(500).json({ message: "Failed to store the photo." });
  }
}

export async function uploadListingPanorama(req: Request, res: Response) {
  try {
    const file = req.file;
    if (!file) return res.status(400).json({ message: "Choose a 360° photo to upload." });
    const mime = sniffFile(file.buffer);
    if (mime !== "image/jpeg" && mime !== "image/webp") {
      return res.status(400).json({ message: "360° photos must be JPEG or WebP." });
    }
    const size = imageSize(file.buffer, mime);
    const ratio = size ? size.width / size.height : 0;
    if (!size || ratio < 1.9 || ratio > 2.1) {
      return res.status(400).json({ message: "360° photos must be about twice as wide as they are tall." });
    }
    const name = await saveListingPhoto(file.buffer, mime);
    const base = `${req.protocol}://${req.get("host")}`;
    res.status(201).json({ imageUrl: `${base}/api/v1/media/listings/${name}` });
  } catch (error) {
    console.error("Failed to store 360 photo:", error);
    res.status(500).json({ message: "Failed to store the 360° photo." });
  }
}

export async function getBarangays(_req: Request, res: Response) {
  res.json({ barangays: CALAPAN_BARANGAYS });
}

export async function getBarangayCenter(req: Request, res: Response) {
  const name = canonicalBarangay(req.query.name);
  if (!name) {
    return res.status(400).json({ message: "Choose a barangay in Calapan City." });
  }

  try {
    const point = await geocodeInCalapan(name);
    if (!point || !isInsideCalapan(point.lat, point.lng)) {
      return res.status(404).json({ message: "That barangay could not be placed on the map. Click the map instead." });
    }
    res.json({ barangay: name, lat: point.lat, lng: point.lng });
  } catch (error) {
    console.error("Geocoding failed:", error);
    res.status(503).json({ message: "The map search is busy. Click the map to place the pin." });
  }
}

export async function getListings(req: Request, res: Response) {
  try {
    const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
    const limit = Math.min(50, Math.max(1, Math.floor(Number(req.query.limit) || 20)));
    const sortKey = req.query.sort === "price_asc" || req.query.sort === "price_desc" || req.query.sort === "newest"
      ? req.query.sort
      : "newest";
    const sort: Record<string, 1 | -1> = sortKey === "price_asc"
      ? { price: 1 }
      : sortKey === "price_desc"
        ? { price: -1 }
        : { createdAt: -1 };
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 80) : "";
    const minPrice = req.query.minPrice === undefined || req.query.minPrice === "" ? null : Number(req.query.minPrice);
    const maxPrice = req.query.maxPrice === undefined || req.query.maxPrice === "" ? null : Number(req.query.maxPrice);
    if ((minPrice != null && !Number.isFinite(minPrice)) || (maxPrice != null && !Number.isFinite(maxPrice)) || (minPrice != null && minPrice < 0) || (maxPrice != null && maxPrice < 0)) {
      return res.status(400).json({ message: "Enter a valid price range." });
    }
    if (minPrice != null && maxPrice != null && minPrice > maxPrice) {
      return res.status(400).json({ message: "Minimum price cannot be higher than maximum price." });
    }
    const type = typeof req.query.type === "string" ? req.query.type.trim().slice(0, 40) : "";
    const capacity = req.query.capacity === undefined || req.query.capacity === "" ? null : Number(req.query.capacity);
    if (capacity != null && (!Number.isFinite(capacity) || capacity < 1)) {
      return res.status(400).json({ message: "Enter a valid capacity." });
    }
    const filter: Record<string, unknown> = {
      available: true,
      verified: true,
      archivedAt: null,
      ownerId: { $in: await activeOwnerIds() },
    };
    if (q) {
      const pattern = new RegExp(escapeRegex(q), "i");
      filter.$or = [{ title: pattern }, { barangay: pattern }, { description: pattern }, { type: pattern }];
    }
    if (minPrice != null || maxPrice != null) {
      filter.price = {
        ...(minPrice != null ? { $gte: minPrice } : {}),
        ...(maxPrice != null ? { $lte: maxPrice } : {}),
      };
    }
    if (type && type !== "All types") filter.type = type;
    const barangayQuery = typeof req.query.barangay === "string" ? req.query.barangay.trim() : "";
    if (barangayQuery) {
      const barangay = canonicalBarangay(barangayQuery);
      if (!barangay) {
        return res.status(400).json({ message: "Choose a barangay in Calapan City." });
      }
      filter.barangay = barangay;
    }
    if (capacity != null) filter.capacity = { $gte: capacity };
    const [listings, total] = await Promise.all([
      Listing.find(filter).select("-reviewNote").sort(sort).skip((page - 1) * limit).limit(limit),
      Listing.countDocuments(filter),
    ]);
    res.json({ listings, page, limit, total, pages: Math.ceil(total / limit) });
  } catch (error) {
    console.error("Failed to fetch listings:", error);
    res.status(500).json({ message: "Failed to fetch listings." });
  }
}

export async function getListingById(req: Request, res: Response) {
  try {
    const id = requireObjectId(req, res, "id");
    if (!id) return;
    const listing = await Listing.findOne({ _id: id, archivedAt: null, verified: true }).select("-reviewNote");
    const owner = listing ? await User.findById(listing.ownerId).select("status") : null;

    if (!listing || !owner || owner.status !== "active") {
      return res.status(404).json({ message: "Listing not found." });
    }

    const virtualTour = await publishedTour(listing._id);
    res.json({ listing, virtualTour });
  } catch (error) {
    console.error("Failed to fetch listing:", error);
    res.status(500).json({ message: "Failed to fetch listing." });
  }
}

export async function getMyListings(req: Request, res: Response) {
  try {
    const listings = await Listing.find({ ownerId: req.auth?.userId, archivedAt: null }).sort({ updatedAt: -1 });
    res.json({ listings });
  } catch (error) {
    console.error("Failed to fetch your listings:", error);
    res.status(500).json({ message: "Failed to fetch your listings." });
  }
}

export async function createListing(req: Request, res: Response) {
  try {
    const {
      title,
      type,
      price,
      description,
      amenities,
      houseRules,
      capacity,
      ownerName,
      imageUrl,
      panoramaUrl,
      panoramas,
    } = req.body;
    const barangay = canonicalBarangay(req.body.barangay);
    const lat = readCoordinate(req.body.lat);
    const lng = readCoordinate(req.body.lng);

    if (!title || !type || !barangay || !price || !description || !capacity || !ownerName) {
      return res.status(400).json({ message: "Missing required listing fields." });
    }

    if (!isSafeHttpUrl(imageUrl)) {
      return res.status(400).json({ message: "A photo link (http or https) is required." });
    }

    const panorama = readPanoramaUrl(panoramaUrl);
    if (!panorama.ok) {
      return res.status(400).json({ message: "The 360° photo link must start with http or https." });
    }
    const rooms = readPanoramas(panoramas);
    if (!rooms.ok) return res.status(400).json({ message: rooms.message });

    if (lat == null || lng == null || !isInsideCalapan(lat, lng)) {
      return res.status(400).json({ message: "Click the map to place the pin inside Calapan City." });
    }

    const listing = await Listing.create({
      title,
      type,
      barangay,
      price,
      lat,
      lng,
      description,
      amenities: amenities ?? [],
      houseRules: houseRules ?? [],
      capacity,
      ownerName,
      ownerId: req.auth?.userId,
      imageUrl,
      panoramaUrl: panorama.url || undefined,
      panoramas: rooms.items,
      verified: false,
      available: true,
      transparency: 0,
    });

    res.status(201).json({ listing });
  } catch (error) {
    console.error("Failed to create listing:", error);
    res.status(500).json({ message: "Failed to create listing." });
  }
}

export async function updateListing(req: Request, res: Response) {
  try {
    const id = requireObjectId(req, res, "id");
    if (!id) return;
    const listing = await Listing.findOne({ _id: id, archivedAt: null });

    if (!listing) {
      return res.status(404).json({ message: "Listing not found." });
    }

    if (listing.ownerId?.toString() !== req.auth?.userId) {
      return res.status(403).json({ message: "You do not own this listing." });
    }

    const allowedFields = [
      "title", "type", "price",
      "description", "amenities", "houseRules", "capacity", "imageUrl",
    ];

    if (req.body.imageUrl !== undefined && !isSafeHttpUrl(req.body.imageUrl)) {
      return res.status(400).json({ message: "A photo link (http or https) is required." });
    }

    const nextBarangay = req.body.barangay === undefined ? null : canonicalBarangay(req.body.barangay);
    if (req.body.barangay !== undefined && !nextBarangay) {
      return res.status(400).json({ message: "Choose a barangay in Calapan City." });
    }

    const nextLat = req.body.lat === undefined ? null : readCoordinate(req.body.lat);
    const nextLng = req.body.lng === undefined ? null : readCoordinate(req.body.lng);
    if ((req.body.lat !== undefined || req.body.lng !== undefined) && (nextLat == null || nextLng == null || !isInsideCalapan(nextLat, nextLng))) {
      return res.status(400).json({ message: "Click the map to place the pin inside Calapan City." });
    }

    const priceChanged = req.body.price !== undefined && Number(req.body.price) !== listing.price;
    const titleChanged = req.body.title !== undefined && req.body.title !== listing.title;
    const descriptionChanged = req.body.description !== undefined && req.body.description !== listing.description;
    const barangayChanged = Boolean(nextBarangay && nextBarangay !== listing.barangay);
    const pinChanged = nextLat != null && nextLng != null && (nextLat !== listing.lat || nextLng !== listing.lng);
    const photoChanged = req.body.imageUrl !== undefined && req.body.imageUrl !== listing.imageUrl;
    const rooms = req.body.panoramas === undefined ? null : readPanoramas(req.body.panoramas);
    if (rooms && !rooms.ok) return res.status(400).json({ message: rooms.message });
    const panorama = readPanoramaUrl(req.body.panoramaUrl);
    if (!panorama.ok) {
      return res.status(400).json({ message: "The 360° photo link must start with http or https." });
    }
    const panoramaChanged = req.body.panoramaUrl !== undefined && panorama.url !== (listing.panoramaUrl ?? "");
    const panoramasChanged = Boolean(rooms?.ok && JSON.stringify(rooms.items) !== JSON.stringify(listing.panoramas ?? []));
    const priceValue = req.body.price === undefined ? null : Number(req.body.price);
    const priceRisky = priceValue != null && priceNeedsReview(listing.price, priceValue);
    const pinRisky = nextLat != null && nextLng != null && pinMovedFar(listing.lat, listing.lng, nextLat, nextLng);
    const owner = listing.verified && listing.ownerId
      ? await User.findById(listing.ownerId).select("status firstName lastName")
      : null;
    const ownerInactive = Boolean(listing.verified && (!owner || owner.status !== "active"));
    const returnToReview = Boolean(listing.verified && (barangayChanged || pinRisky || priceRisky || ownerInactive));
    const stayedLive = Boolean(listing.verified && !returnToReview && (
      titleChanged || descriptionChanged || photoChanged || panoramaChanged || panoramasChanged || (priceChanged && !priceRisky) || (pinChanged && !pinRisky)
    ));

    if (nextBarangay) listing.barangay = nextBarangay;
    if (nextLat != null && nextLng != null) {
      listing.lat = nextLat;
      listing.lng = nextLng;
    }

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        (listing as any)[field] = req.body[field];
      }
    }

    if (req.body.panoramaUrl !== undefined) {
      listing.panoramaUrl = panorama.url || undefined;
    }
    if (rooms?.ok) listing.panoramas = rooms.items;

    if (returnToReview) {
      listing.verified = false;
      listing.reviewNote = undefined;
      listing.reviewedAt = undefined;
    }

    await runWithTransaction(async (session) => {
      await listing.save(session ? { session } : undefined);
      if (returnToReview) {
        const admins = await User.find({
          defaultRole: { $in: ["admin", "superadmin"] },
          status: "active",
        }).select("_id");
        await Promise.all(admins.map((admin) => notify(
          admin._id,
          "listing_pending_review",
          "Listing needs review",
          `${listing.title} was edited and is waiting for approval again.`,
          session
        )));
      } else if (stayedLive) {
        const note = [
          titleChanged ? "title" : "",
          descriptionChanged ? "description" : "",
          priceChanged ? "price" : "",
          photoChanged ? "photo" : "",
          panoramaChanged || panoramasChanged ? "360 photo" : "",
          pinChanged ? "pin" : "",
        ].filter(Boolean).join(", ");
        await AuditLog.create(
          [{
            actorId: req.auth?.userId,
            actorName: owner ? `${owner.firstName} ${owner.lastName}` : "Owner",
            action: "Updated approved listing",
            targetType: "listing",
            targetId: listing._id,
            targetLabel: listing.title,
            note: note || undefined,
          }],
          session ? { session } : undefined
        );
      }
    });

    res.json({
      listing,
      message: returnToReview
        ? "Saved. A location change or a large price change sends this listing back to review."
        : "Listing updated.",
    });
  } catch (error) {
    console.error("Failed to update listing:", error);
    res.status(500).json({ message: "Failed to update listing." });
  }
}

export async function archiveListing(req: Request, res: Response) {
  try {
    const id = requireObjectId(req, res, "id");
    if (!id) return;
    const listing = await Listing.findOne({ _id: id, ownerId: req.auth?.userId, archivedAt: null });
    if (!listing) return res.status(404).json({ message: "Listing not found." });

    const activeReservations = await Reservation.find({
      unitId: listing._id,
      isActive: true,
      queueStatus: { $in: ["queued", "payment_pending", "confirmed"] },
    });
    const hasConfirmedReservation = activeReservations.some((reservation) => reservation.queueStatus === "confirmed");

    await runWithTransaction(async (session) => {
      listing.archivedAt = new Date();
      listing.available = true;
      await listing.save(session ? { session } : undefined);

      for (const reservation of activeReservations) {
        reservation.queueStatus = "cancelled";
        reservation.isActive = false;
        reservation.cancellationReason = "The owner removed this listing. Any completed payment requires refund handling.";
        await reservation.save(session ? { session } : undefined);
        await Payment.updateMany(
          { reservationId: reservation._id, status: "pending" },
          { $set: { status: "cancelled" } },
          session ? { session } : undefined
        );
        await Payment.updateMany(
          { reservationId: reservation._id, status: "paid" },
          { $set: { status: "needs_refund", note: "Listing removed by owner. Refund handling is required." } },
          session ? { session } : undefined
        );
        await notify(
          reservation.tenantId,
          "listing_removed",
          "Listing removed",
          `${listing.title} was removed by the owner. Your reservation was cancelled. Contact RENTA about any completed payment.`,
          session
        );
      }
    });

    res.json({
      message: hasConfirmedReservation
        ? "Listing removed. Active reservations were cancelled and completed payments were flagged for refund handling."
        : "Listing removed. Active reservations and pending payments were cancelled.",
    });
  } catch (error) {
    console.error("Failed to remove listing:", error);
    res.status(500).json({ message: "Failed to remove listing." });
  }
}