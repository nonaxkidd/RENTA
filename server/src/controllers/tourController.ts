import { Request, Response } from "express";
import mongoose from "mongoose";
import { CaptureSession } from "../models/CaptureSession";
import { Listing } from "../models/Listing";
import { ITourHotspot, ITourScene, IVirtualTour, VirtualTour } from "../models/VirtualTour";
import { deleteTourCapture, saveListingPhoto, saveTourCapture, sniffFile } from "../utils/files";
import { requireObjectId } from "../utils/params";
import { stitchCaptures } from "../utils/stitchPanorama";

const MIN_SHOTS = 10;
const MAX_SHOTS = 12;
const MAX_ROOMS = 8;

function sameRoom(left: string, right: string) {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

function present(tour: IVirtualTour) {
  return {
    status: tour.status,
    scenes: tour.scenes.map((scene) => ({
      roomName: scene.roomName,
      panoramaUrl: scene.panoramaUrl,
      thumbnailUrl: scene.thumbnailUrl,
      initialYaw: scene.initialYaw,
      initialPitch: scene.initialPitch,
      initialHfov: scene.initialHfov,
    })),
    hotspots: tour.hotspots.map((hotspot) => ({
      sourceRoom: hotspot.sourceRoom,
      destinationRoom: hotspot.destinationRoom,
      pitch: hotspot.pitch,
      yaw: hotspot.yaw,
      label: hotspot.label,
    })),
  };
}

export async function publishedTour(listingId: mongoose.Types.ObjectId) {
  const tour = await VirtualTour.findOne({ listingId, status: "published" });
  return tour ? present(tour) : null;
}

async function managedListing(req: Request, id: string): Promise<{ ok: false; status: 403 | 404; message: string } | { ok: true; listing: NonNullable<Awaited<ReturnType<typeof Listing.findOne>>> }> {
  const listing = await Listing.findOne({ _id: id, archivedAt: null });
  if (!listing) return { ok: false, status: 404, message: "Listing not found." };
  const staff = req.auth?.role === "admin" || req.auth?.role === "superadmin";
  if (!staff && String(listing.ownerId) !== req.auth?.userId) {
    return { ok: false, status: 403, message: "You can only manage tours for your own listings." };
  }
  return { ok: true, listing };
}

function readNumber(value: unknown, min: number, max: number, fallback: number) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function readHotspots(value: unknown, rooms: string[]): { ok: true; items: ITourHotspot[] } | { ok: false; message: string } {
  if (!Array.isArray(value)) return { ok: false, message: "Room links must be a list." };
  if (value.length > 16) return { ok: false, message: "A tour can have at most 16 room links." };
  const items: ITourHotspot[] = [];
  for (const entry of value) {
    const sourceRoom = rooms.find((room) => sameRoom(room, String(entry?.sourceRoom ?? "")));
    const destinationRoom = rooms.find((room) => sameRoom(room, String(entry?.destinationRoom ?? "")));
    const label = String(entry?.label ?? "").trim();
    if (!sourceRoom || !destinationRoom || sourceRoom === destinationRoom) {
      return { ok: false, message: "Each room link needs two different rooms that are already in the tour." };
    }
    if (label.length < 1 || label.length > 40) {
      return { ok: false, message: "Each room link needs a label of up to 40 characters." };
    }
    items.push({
      sourceRoom,
      destinationRoom,
      pitch: readNumber(entry?.pitch, -90, 90, 0),
      yaw: readNumber(entry?.yaw, -180, 180, 0),
      label,
    });
  }
  return { ok: true, items };
}

export async function getVirtualTour(req: Request, res: Response) {
  try {
    const id = requireObjectId(req, res, "id");
    if (!id) return;
    const owned = await managedListing(req, id);
    if (!owned.ok) return res.status(owned.status).json({ message: owned.message });
    const tour = await VirtualTour.findOne({ listingId: owned.listing._id });
    res.json({ tour: tour ? present(tour) : null });
  } catch (error) {
    console.error("Failed to load virtual tour:", error);
    res.status(500).json({ message: "Failed to load the virtual tour." });
  }
}

export async function stitchTourRoom(req: Request, res: Response) {
  const id = requireObjectId(req, res, "id");
  if (!id) return;
  try {
    const owned = await managedListing(req, id);
    if (!owned.ok) return res.status(owned.status).json({ message: owned.message });

    const roomName = String(req.body.roomName ?? "").trim();
    if (roomName.length < 1 || roomName.length > 40) {
      return res.status(400).json({ message: "Enter a room name of up to 40 characters." });
    }
    const files = Array.isArray(req.files) ? req.files : [];
    if (files.length < MIN_SHOTS || files.length > MAX_SHOTS) {
      return res.status(400).json({ message: "Capture all 10 guided photos before stitching. You can send up to 12." });
    }
    for (const file of files) {
      const mime = sniffFile(file.buffer);
      if (mime !== "image/jpeg" && mime !== "image/webp") {
        return res.status(400).json({ message: "Captures must be JPEG or WebP photos." });
      }
    }

    const previous = await CaptureSession.find({ listingId: owned.listing._id, roomName });
    for (const session of previous) {
      await Promise.all(session.files.map((name) => deleteTourCapture(name)));
    }
    await CaptureSession.deleteMany({ listingId: owned.listing._id, roomName });

    const stored: string[] = [];
    for (const file of files) stored.push(await saveTourCapture(file.buffer));
    const session = await CaptureSession.create({
      listingId: owned.listing._id,
      roomName,
      userId: req.auth!.userId,
      status: "processing",
      photoCount: files.length,
      files: stored,
    });

    const stitched = await stitchCaptures(files.map((file) => file.buffer));
    if ("error" in stitched) {
      session.status = "failed";
      session.failure = stitched.error.slice(0, 400);
      await session.save();
      return res.status(stitched.unavailable ? 503 : 422).json({ message: stitched.error });
    }

    const panoramaName = await saveListingPhoto(stitched.panorama, "image/jpeg");
    const thumbName = await saveListingPhoto(stitched.thumbnail, "image/jpeg");
    const base = `${req.protocol}://${req.get("host")}`;
    const scene: ITourScene = {
      roomName,
      panoramaUrl: `${base}/api/v1/media/listings/${panoramaName}`,
      thumbnailUrl: `${base}/api/v1/media/listings/${thumbName}`,
      initialYaw: 0,
      initialPitch: 0,
      initialHfov: 100,
    };

    let tour = await VirtualTour.findOne({ listingId: owned.listing._id });
    if (!tour) {
      tour = new VirtualTour({
        listingId: owned.listing._id,
        createdBy: req.auth!.userId,
        status: "draft",
        scenes: [],
        hotspots: [],
      });
    }
    const index = tour.scenes.findIndex((item) => sameRoom(item.roomName, roomName));
    if (index < 0 && tour.scenes.length >= MAX_ROOMS) {
      session.status = "failed";
      session.failure = "A tour can have at most 8 rooms.";
      await session.save();
      return res.status(400).json({ message: "A tour can have at most 8 rooms." });
    }
    if (index >= 0) {
      scene.initialYaw = tour.scenes[index].initialYaw;
      scene.initialPitch = tour.scenes[index].initialPitch;
      scene.initialHfov = tour.scenes[index].initialHfov;
      tour.scenes.splice(index, 1, scene);
    } else {
      tour.scenes.push(scene);
    }
    tour.markModified("scenes");
    await tour.save();
    session.status = "stitched";
    await session.save();
    res.status(201).json({
      tour: present(tour),
      message: stitched.partial
        ? "Room stitched. The dark area is the part of the room that was not photographed. Tenants cannot see it until you publish."
        : "Room stitched. Tenants cannot see the tour until you publish it.",
    });
  } catch (error) {
    console.error("Failed to stitch tour room:", error);
    res.status(500).json({ message: "The photos could not be stitched." });
  }
}

export async function updateVirtualTour(req: Request, res: Response) {
  try {
    const id = requireObjectId(req, res, "id");
    if (!id) return;
    const owned = await managedListing(req, id);
    if (!owned.ok) return res.status(owned.status).json({ message: owned.message });
    const tour = await VirtualTour.findOne({ listingId: owned.listing._id });
    if (!tour) return res.status(404).json({ message: "Capture a room before editing the tour." });

    if (req.body.status !== undefined && req.body.status !== "draft" && req.body.status !== "published") {
      return res.status(400).json({ message: "Choose draft or published." });
    }
    if (req.body.status === "published" && tour.scenes.length < 1) {
      return res.status(400).json({ message: "Add a room before publishing the tour." });
    }
    if (Array.isArray(req.body.scenes)) {
      for (const item of req.body.scenes) {
        const scene = tour.scenes.find((entry) => sameRoom(entry.roomName, String(item?.roomName ?? "")));
        if (!scene) continue;
        scene.initialYaw = readNumber(item?.initialYaw, -180, 180, scene.initialYaw);
        scene.initialPitch = readNumber(item?.initialPitch, -90, 90, scene.initialPitch);
        scene.initialHfov = readNumber(item?.initialHfov, 50, 120, scene.initialHfov);
      }
      tour.markModified("scenes");
    }
    if (req.body.hotspots !== undefined) {
      const hotspots = readHotspots(req.body.hotspots, tour.scenes.map((scene) => scene.roomName));
      if (!hotspots.ok) return res.status(400).json({ message: hotspots.message });
      tour.hotspots = hotspots.items;
    }
    if (req.body.status === "draft" || req.body.status === "published") tour.status = req.body.status;
    await tour.save();
    res.json({
      tour: present(tour),
      message: tour.status === "published" ? "Virtual tour published." : "Virtual tour saved as a draft.",
    });
  } catch (error) {
    console.error("Failed to update virtual tour:", error);
    res.status(500).json({ message: "Failed to update the virtual tour." });
  }
}

export async function deleteTourScene(req: Request, res: Response) {
  try {
    const id = requireObjectId(req, res, "id");
    if (!id) return;
    const owned = await managedListing(req, id);
    if (!owned.ok) return res.status(owned.status).json({ message: owned.message });
    const roomName = String(req.body.roomName ?? "").trim();
    const tour = await VirtualTour.findOne({ listingId: owned.listing._id });
    if (!tour || !roomName) return res.status(404).json({ message: "That room is not in the tour." });
    const next = tour.scenes.filter((scene) => !sameRoom(scene.roomName, roomName));
    if (next.length === tour.scenes.length) return res.status(404).json({ message: "That room is not in the tour." });
    tour.scenes.splice(0, tour.scenes.length, ...next);
    tour.hotspots = tour.hotspots.filter((hotspot) => !sameRoom(hotspot.sourceRoom, roomName) && !sameRoom(hotspot.destinationRoom, roomName));
    if (tour.scenes.length === 0) tour.status = "draft";
    tour.markModified("scenes");
    await tour.save();
    res.json({ tour: present(tour), message: "Room removed." });
  } catch (error) {
    console.error("Failed to remove tour room:", error);
    res.status(500).json({ message: "Failed to remove the room." });
  }
}
