import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { Listing } from "../models/Listing";
import { Notification } from "../models/Notification";
import { Reservation } from "../models/Reservation";
import { User } from "../models/User";
import { encodeEquirectJpeg } from "../utils/equirectJpeg";
import { saveEncryptedDoc, saveListingPhoto } from "../utils/files";

dotenv.config();

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

const accounts = [
  { firstName: "RENTA", lastName: "Superadmin", email: "superadmin@renta.local", password: "SuperAdmin12345!", role: "superadmin" as const, phone: "09170000001" },
  { firstName: "RENTA", lastName: "Administrator", email: "admin@renta.local", password: "Admin12345!", role: "admin" as const, phone: "09170000002" },
  { firstName: "Maria", lastName: "Santos", email: "owner@gmail.com", password: "Owner12345!", role: "owner" as const, phone: "09170000003" },
  { firstName: "Juan", lastName: "Dela Cruz", email: "tenant@gmail.com", password: "Tenant12345!", role: "tenant" as const, phone: "09181234567" },
  { firstName: "Pedro", lastName: "Pending", email: "demo.pending.owner@gmail.com", password: "Owner12345!", role: "owner" as const, phone: "09170000004", pending: true },
];

const approved = [
  ["Demo · Bayanan room", "Private room", "Bayanan I", 4200],
  ["Demo · Balite studio", "Studio unit", "Balite", 6800],
  ["Demo · Ilaya bedspace", "Bedspace", "Ilaya", 2200],
  ["Demo · Lazareto 1BR", "1BR unit", "Lazareto", 9100],
  ["Demo · Guinobatan 2BR", "2BR unit", "Guinobatan", 12500],
  ["Demo · Gutad room", "Private room", "Gutad", 4500],
  ["Demo · Camilmil studio", "Studio unit", "Camilmil", 7300],
  ["Demo · Masipit bedspace", "Bedspace", "Masipit", 1800],
  ["Demo · Suqui 1BR", "1BR unit", "Suqui", 8600],
  ["Demo · Wawa 2BR", "2BR unit", "Wawa", 11000],
  ["Demo · Salong room", "Private room", "Salong", 3900],
  ["Demo · Tibag studio", "Studio unit", "Tibag", 6400],
] as const;

const reservationPlan = [
  "queued",
  "payment_pending",
  "confirmed",
  "rejected",
  "expired",
  "cancelled",
  "conflict",
] as const;

async function ensureAccount(account: (typeof accounts)[number]) {
  const existing = await User.findOne({ email: account.email });
  if (existing) return existing;
  return User.create({
    firstName: account.firstName,
    lastName: account.lastName,
    email: account.email,
    phone: account.phone,
    passwordHash: await bcrypt.hash(account.password, 12),
    defaultRole: account.role,
    emailVerified: true,
    status: "pending" in account && account.pending ? "pending" : "active",
  });
}

async function placeholderUrl() {
  const name = await saveListingPhoto(PNG, "image/png");
  return `/api/v1/media/listings/${name}`;
}

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("Refusing to seed while NODE_ENV=production.");
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is missing from .env");
  await mongoose.connect(process.env.MONGODB_URI);

  const users = [];
  for (const account of accounts) users.push(await ensureAccount(account));
  const owner = users.find((user) => user.email === "owner@gmail.com");
  const tenant = users.find((user) => user.email === "tenant@gmail.com");
  const admin = users.find((user) => user.email === "admin@renta.local");
  const pending = users.find((user) => user.email === "demo.pending.owner@gmail.com");
  if (!owner || !tenant || !admin || !pending) throw new Error("Demo accounts were not created.");

  if (!pending.verification?.idDocumentKey || !pending.verification.authorityDocumentKey) {
    pending.status = "pending";
    pending.verification = {
      idDocumentKey: await saveEncryptedDoc(PNG),
      idDocumentMime: "image/png",
      authorityDocumentKey: await saveEncryptedDoc(PNG),
      authorityDocumentMime: "image/png",
      submittedAt: new Date(),
    };
    await pending.save();
  }

  const listings = [];
  for (let index = 0; index < approved.length; index += 1) {
    const [title, type, barangay, price] = approved[index];
    const lat = 13.4092 + index * 0.00036;
    const lng = 121.1834 - index * 0.00055;
    let listing = await Listing.findOne({ title, ownerId: owner._id });
    if (!listing) {
      listing = await Listing.create({
        title,
        type,
        barangay,
        price,
        transparency: 80 + (index % 15),
        verified: true,
        lat,
        lng,
        description: `${type} in ${barangay} for the local RENTA demo.`,
        amenities: ["Wi-Fi", "Shared kitchen"],
        houseRules: ["Quiet hours after 10 PM"],
        capacity: type === "2BR unit" ? 4 : type === "1BR unit" ? 3 : 2,
        available: true,
        ownerName: "Maria Santos",
        ownerId: owner._id,
        imageUrl: await placeholderUrl(),
        reviewedAt: new Date(),
      });
    } else if (listing.lat !== lat || listing.lng !== lng) {
      listing.lat = lat;
      listing.lng = lng;
      await listing.save();
    }
    listings.push(listing);
  }

  const samplePhotoIds = listings
    .filter((listing) => listing.panoramaUrl || listing.imageUrl?.includes("/media/listings/"))
    .map((listing) => listing._id);
  if (samplePhotoIds.length > 0) {
    await Listing.updateMany({ _id: { $in: samplePhotoIds } }, { $unset: { panoramaUrl: "", imageUrl: "" } });
  }

  const width = 512;
  const height = 256;
  const interior = (wall: number[], floor: number[]) => (x: number, y: number) => {
    const across = x / width;
    const down = y / height;
    if (down < 0.22) return [240, 236, 226];
    if (down > 0.74) return floor;
    const window = across > 0.16 && across < 0.34 && down > 0.32 && down < 0.58;
    if (window) return across < 0.18 || across > 0.32 || down < 0.34 || down > 0.56 ? [96, 82, 68] : [198, 220, 214];
    const door = across > 0.62 && across < 0.74 && down > 0.38;
    if (door) return [104, 76, 54];
    return wall;
  };
  const living = await saveListingPhoto(encodeEquirectJpeg(width, height, interior([214, 198, 176], [176, 132, 86])), "image/jpeg");
  const bedroom = await saveListingPhoto(encodeEquirectJpeg(width, height, interior([186, 170, 156], [112, 82, 58])), "image/jpeg");
  const media = (name: string) => `/api/v1/media/listings/${name}`;
  const rooms = [
    { label: "Living room", url: media(living) },
    { label: "Bedroom", url: media(bedroom) },
  ];
  for (const listing of listings.slice(0, 2)) {
    await Listing.updateOne({ _id: listing._id }, { $set: { panoramas: rooms } });
  }

  let disapproved = await Listing.findOne({ title: "Demo · Disapproved room", ownerId: owner._id });
  if (!disapproved) {
    disapproved = await Listing.create({
      title: "Demo · Disapproved room",
      type: "Private room",
      barangay: "Balingayan",
      price: 3000,
      transparency: 40,
      verified: false,
      lat: 13.4,
      lng: 121.19,
      description: "This demo listing was disapproved and stays hidden from the public.",
      amenities: [],
      houseRules: [],
      capacity: 1,
      available: true,
      ownerName: "Maria Santos",
      ownerId: owner._id,
      imageUrl: await placeholderUrl(),
      reviewNote: "The photo does not show the room. Upload a clearer picture.",
      reviewedAt: new Date(),
    });
  }

  for (let index = 0; index < reservationPlan.length; index += 1) {
    const queueStatus = reservationPlan[index];
    const listing = listings[index];
    const existing = await Reservation.findOne({ tenantId: tenant._id, unitId: listing._id, notes: `demo-seed:${queueStatus}` });
    if (existing) continue;
    const active = queueStatus === "queued" || queueStatus === "payment_pending" || queueStatus === "confirmed";
    await Reservation.create({
      tenantId: tenant._id,
      unitId: listing._id,
      intendedMoveIn: new Date(Date.now() + (index + 3) * 24 * 60 * 60 * 1000),
      occupants: 1,
      notes: `demo-seed:${queueStatus}`,
      serverTimestamp: new Date(Date.now() - index * 60000),
      queueStatus,
      isActive: active,
      ownerDecision: queueStatus === "rejected" ? "rejected" : queueStatus === "queued" ? undefined : "approved",
      downPaymentAmount: queueStatus === "queued" || queueStatus === "rejected" ? undefined : listing.price,
      cancellationReason: active ? undefined : `Demo reservation is ${queueStatus}.`,
    });
  }

  const notes = [
    [tenant._id, "reservation_approved", "Demo reservation approved", "A demo reservation is waiting for the one-month down payment."],
    [owner._id, "reservation_requested", "Demo reservation request", "A tenant requested a demo listing."],
    [admin._id, "listing_pending_review", "Demo listing needs review", "A demo listing is waiting for an admin decision."],
  ] as const;

  for (const [userId, kind, title, body] of notes) {
    const found = await Notification.findOne({ userId, title });
    if (!found) await Notification.create({ userId, kind, title, body, read: false });
  }

  console.log(`Demo data ready. Approved listings: ${listings.length}. Disapproved: ${disapproved.title}. Pending owner: ${pending.email}.`);
  await mongoose.disconnect();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Demo seed failed.");
  process.exit(1);
});
