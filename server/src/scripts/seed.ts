import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { AuditLog } from "../models/AuditLog";
import { Listing } from "../models/Listing";
import { Notification } from "../models/Notification";
import { OwnerReview } from "../models/OwnerReview";
import { Payment } from "../models/Payment";
import { Reservation } from "../models/Reservation";
import { User } from "../models/User";
import { saveEncryptedDoc } from "../utils/files";

dotenv.config();

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

const accounts = [
  { firstName: "RENTA", lastName: "Superadmin", email: "superadmin@renta.local", password: "SuperAdmin12345!", role: "superadmin" as const, phone: "09170000001", status: "active" as const },
  { firstName: "RENTA", lastName: "Administrator", email: "admin@renta.local", password: "Admin12345!", role: "admin" as const, phone: "09170000002", status: "active" as const },
  { firstName: "Maria", lastName: "Santos", email: "owner@gmail.com", password: "Owner12345!", role: "owner" as const, phone: "09170000003", status: "active" as const },
  { firstName: "Juan", lastName: "Dela Cruz", email: "tenant@gmail.com", password: "Tenant12345!", role: "tenant" as const, phone: "09181234567", status: "active" as const },
  { firstName: "Pedro", lastName: "Pending", email: "demo.pending.owner@gmail.com", password: "Owner12345!", role: "owner" as const, phone: "09170000004", status: "pending" as const },
  { firstName: "Rosa", lastName: "Rejected", email: "demo.rejected.owner@gmail.com", password: "Owner12345!", role: "owner" as const, phone: "09170000005", status: "rejected" as const },
  { firstName: "Luis", lastName: "Suspended", email: "demo.suspended.owner@gmail.com", password: "Owner12345!", role: "owner" as const, phone: "09170000006", status: "suspended" as const },
];

const photos = [
  "https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?auto=format&fit=crop&w=1200&q=80",
  "https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=1200&q=80",
  "https://images.unsplash.com/photo-1493809842364-78817add7ffb?auto=format&fit=crop&w=1200&q=80",
  "https://images.unsplash.com/photo-1505693416388-ac5ce068fe85?auto=format&fit=crop&w=1200&q=80",
  "https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?auto=format&fit=crop&w=1200&q=80",
];

const rows = [
  ["Seed · Bayanan room", "Private room", "Bayanan I", 4200, true, true],
  ["Seed · Balite studio", "Studio unit", "Balite", 6800, true, true],
  ["Seed · Ilaya bedspace", "Bedspace", "Ilaya", 2200, true, false],
  ["Seed · Lazareto 1BR", "1BR unit", "Lazareto", 9100, true, true],
  ["Seed · Guinobatan 2BR", "2BR unit", "Guinobatan", 12500, true, true],
  ["Seed · Gutad room", "Private room", "Gutad", 4500, true, true],
  ["Seed · Camilmil studio", "Studio unit", "Camilmil", 7300, true, true],
  ["Seed · Masipit bedspace", "Bedspace", "Masipit", 1800, true, true],
  ["Seed · Suqui 1BR", "1BR unit", "Suqui", 8600, true, true],
  ["Seed · Wawa 2BR", "2BR unit", "Wawa", 11000, true, true],
  ["Seed · Salong room", "Private room", "Salong", 3900, true, true],
  ["Seed · Tibag studio", "Studio unit", "Tibag", 6400, true, true],
  ["Seed · Biga 1BR", "1BR unit", "Biga", 7800, true, true],
  ["Seed · Lumangbayan room", "Private room", "Lumangbayan", 3600, false, true],
  ["Seed · Disapproved room", "Private room", "Balingayan", 3000, false, true],
  ["Seed · Pending studio", "Studio unit", "Calero", 5400, false, true],
] as const;

const reservationPlan = ["queued", "payment_pending", "confirmed", "rejected", "expired", "cancelled", "conflict"] as const;
const paymentPlan = ["pending", "paid", "cancelled", "needs_refund"] as const;

async function ensureAccount(account: (typeof accounts)[number]) {
  let user = await User.findOne({ email: account.email });
  if (!user) {
    user = await User.create({
      firstName: account.firstName,
      lastName: account.lastName,
      email: account.email,
      phone: account.phone,
      passwordHash: await bcrypt.hash(account.password, 12),
      defaultRole: account.role,
      emailVerified: true,
      status: account.status,
    });
  }
  return user;
}

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to seed while NODE_ENV=production.");
  }
  const uri = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/renta";
  await mongoose.connect(uri);

  if (process.argv.includes("--reset")) {
    const emails = accounts.map((account) => account.email);
    const users = await User.find({ email: { $in: emails } }).select("_id");
    const ids = users.map((user) => user._id);
    const listings = await Listing.find({ $or: [{ ownerId: { $in: ids } }, { title: /^Seed · / }] }).select("_id");
    const listingIds = listings.map((listing) => listing._id);
    await Payment.deleteMany({ $or: [{ tenantId: { $in: ids } }, { listingId: { $in: listingIds } }] });
    await Reservation.deleteMany({ $or: [{ tenantId: { $in: ids } }, { unitId: { $in: listingIds } }] });
    await OwnerReview.deleteMany({ $or: [{ tenantId: { $in: ids } }, { listingId: { $in: listingIds } }] });
    await AuditLog.deleteMany({ actorId: { $in: ids } });
    await Notification.deleteMany({ userId: { $in: ids } });
    await Listing.deleteMany({ _id: { $in: listingIds } });
    await User.deleteMany({ _id: { $in: ids } });
  }

  const users = [];
  for (const account of accounts) users.push(await ensureAccount(account));
  const owner = users.find((user) => user.email === "owner@gmail.com");
  const tenant = users.find((user) => user.email === "tenant@gmail.com");
  const admin = users.find((user) => user.email === "admin@renta.local");
  const pending = users.find((user) => user.email === "demo.pending.owner@gmail.com");
  if (!owner || !tenant || !admin || !pending) throw new Error("Demo accounts were not created.");

  if (!pending.verification?.idDocumentKey) {
    pending.verification = {
      idDocumentKey: await saveEncryptedDoc(PNG),
      idDocumentMime: "image/png",
      authorityDocumentKey: await saveEncryptedDoc(PNG),
      authorityDocumentMime: "image/png",
      submittedAt: new Date(),
    };
    await pending.save();
  }

  const demoRooms = [
    { label: "Hall", url: "https://upload.wikimedia.org/wikipedia/commons/thumb/6/67/Castle_Church_of_Lutherstadt_Wittenberg_%28interior%2C_full_spherical_panoramic_image%2C_equirectangular_projection%29.jpg/1920px-Castle_Church_of_Lutherstadt_Wittenberg_%28interior%2C_full_spherical_panoramic_image%2C_equirectangular_projection%29.jpg" },
    { label: "Reading room", url: "https://pannellum.org/images/alma.jpg" },
  ];

  const listings = [];
  for (let index = 0; index < rows.length; index += 1) {
    const [title, type, barangay, price, verified, available] = rows[index];
    let listing = await Listing.findOne({ title, ownerId: owner._id });
    const note = title.includes("Disapproved") ? "The photo does not show the room." : undefined;
    if (!listing) {
      listing = await Listing.create({
        title,
        type,
        barangay,
        price,
        transparency: 70 + (index % 20),
        verified,
        lat: 13.36 + (index % 5) * 0.01,
        lng: 121.15 + (index % 4) * 0.02,
        description: `${type} for long-term rent in ${barangay}, Calapan City.`,
        amenities: ["Wi-Fi", "Shared kitchen"],
        houseRules: ["Quiet hours after 10 PM"],
        capacity: type === "2BR unit" ? 4 : type === "1BR unit" ? 3 : 2,
        available,
        ownerName: "Maria Santos",
        ownerId: owner._id,
        imageUrl: photos[index % photos.length],
        reviewNote: note,
        reviewedAt: verified || note ? new Date() : undefined,
        panoramas: index < 3 ? demoRooms : undefined,
      });
    } else if (index < 3) {
      listing.panoramas = demoRooms;
      await listing.save();
    }
    listings.push(listing);
  }

  for (let index = 0; index < reservationPlan.length; index += 1) {
    const queueStatus = reservationPlan[index];
    const listing = listings[index];
    const notes = `seed:${queueStatus}`;
    let reservation = await Reservation.findOne({ tenantId: tenant._id, unitId: listing._id, notes });
    if (!reservation) {
      const active = queueStatus === "queued" || queueStatus === "payment_pending" || queueStatus === "confirmed";
      reservation = await Reservation.create({
        tenantId: tenant._id,
        unitId: listing._id,
        intendedMoveIn: new Date(Date.now() + (index + 3) * 86400000),
        occupants: 1,
        notes,
        serverTimestamp: new Date(Date.now() - index * 60000),
        queueStatus,
        isActive: active,
        ownerDecision: queueStatus === "rejected" ? "rejected" : queueStatus === "queued" ? undefined : "approved",
        downPaymentAmount: listing.price,
        cancellationReason: active ? undefined : `Seed reservation is ${queueStatus}.`,
      });
    }
    const paymentStatus = paymentPlan[index];
    if (paymentStatus && !(await Payment.findOne({ reservationId: reservation._id, note: `seed:${paymentStatus}` }))) {
      await Payment.create({
        reservationId: reservation._id,
        listingId: listing._id,
        tenantId: tenant._id,
        amount: listing.price,
        provider: "sandbox",
        providerSessionId: `seed-${queueStatus}`,
        status: paymentStatus,
        note: `seed:${paymentStatus}`,
        paidAt: paymentStatus === "paid" || paymentStatus === "needs_refund" ? new Date() : undefined,
      });
    }
  }

  const reviewed = listings[2];
  if (!(await OwnerReview.findOne({ listingId: reviewed._id, tenantId: tenant._id }))) {
    await OwnerReview.create({
      listingId: reviewed._id,
      ownerId: owner._id,
      tenantId: tenant._id,
      tenantName: "Juan Dela Cruz",
      rating: 5,
      comment: "Quiet room and the owner replied quickly.",
    });
  }

  const favoriteIds = listings.slice(0, 2).map((listing) => listing._id);
  if (!tenant.favorites?.some((id) => String(id) === String(favoriteIds[0]))) {
    tenant.favorites = favoriteIds;
    tenant.history = [{ listing: listings[0]._id, viewedAt: new Date() }];
    await tenant.save();
  }

  if (!(await AuditLog.findOne({ action: "Seeded demo data", targetId: owner._id }))) {
    await AuditLog.create({
      actorId: admin._id,
      actorName: "RENTA Administrator",
      action: "Seeded demo data",
      targetType: "owner",
      targetId: owner._id,
      targetLabel: owner.email,
      note: "Local sample data.",
    });
  }

  if (!(await Notification.findOne({ userId: tenant._id, title: "Seed reservation update" }))) {
    await Notification.create({
      userId: tenant._id,
      kind: "reservation_approved",
      title: "Seed reservation update",
      body: "A sample reservation is ready to review.",
      read: false,
    });
  }

  console.log(`Seed ready. Listings: ${listings.length}. Accounts: ${accounts.map((account) => account.email).join(", ")}.`);
  await mongoose.disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
