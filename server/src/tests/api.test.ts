import bcrypt from "bcryptjs";
import fs from "fs";
import type { Express } from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import path from "path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { encodeEquirectJpeg } from "../utils/equirectJpeg";
import { isFullSphere } from "../utils/stitchPanorama";
import { User } from "../models/User";
import { VirtualTour } from "../models/VirtualTour";
import { Payment } from "../models/Payment";
import { Listing } from "../models/Listing";
import { AuditLog } from "../models/AuditLog";

let mongo: MongoMemoryServer;
let app: Express;

const password = "Verify12345!";
const moveIn = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();

async function hash(value: string) {
  return bcrypt.hash(value, 4);
}

async function makeUser(email: string, role: "tenant" | "owner" | "admin" | "superadmin", phone: string) {
  return User.create({
    firstName: "Test",
    lastName: role,
    email,
    phone,
    passwordHash: await hash(password),
    defaultRole: role,
    emailVerified: true,
    status: "active",
  });
}

async function login(email: string) {
  const response = await request(app).post("/api/v1/auth/login").send({ email, password });
  return response.body.token as string;
}

async function listingFor(ownerToken: string, title: string, price: number, barangay = "Ilaya") {
  const created = await request(app).post("/api/v1/listings").set("Authorization", `Bearer ${ownerToken}`).send({
    title,
    type: "Private room",
    barangay,
    price,
    description: "Test listing for the suite.",
    capacity: 2,
    ownerName: "Test owner",
    imageUrl: "https://example.com/renta-photo.jpg",
    lat: 13.36,
    lng: 121.18,
  });
  return created.body.listing._id as string;
}

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  const loaded = await import("../server.js");
  app = loaded.app;
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

describe("RENTA API", () => {
  it("registers a tenant, blocks login until the OTP is confirmed, then signs in", async () => {
    const lines: string[] = [];
    const original = console.log;
    console.log = (...args: unknown[]) => {
      lines.push(args.map(String).join(" "));
    };
    const email = "otp.tenant@gmail.com";
    const registered = await request(app).post("/api/v1/auth/register").send({
      firstName: "Otp",
      lastName: "Tenant",
      email,
      phone: "09170001121",
      password,
      role: "tenant",
    });
    console.log = original;
    const code = lines.join("\n").match(/OTP for .+: (\d{6})/)?.[1];
    expect(registered.status).toBe(201);
    expect(code).toMatch(/^\d{6}$/);

    const blocked = await request(app).post("/api/v1/auth/login").send({ email, password });
    expect(blocked.status).toBe(403);
    expect(blocked.body.needsOtp).toBe(true);

    const verified = await request(app).post("/api/v1/auth/verify-otp").send({ email, code });
    expect(verified.status).toBe(200);
    expect(verified.body.token).toBeTruthy();
  });

  it("resets a password with email, a 6-digit code, then a new password", async () => {
    const email = "reset.tenant@gmail.com";
    await makeUser(email, "tenant", "09170001240");
    const lines: string[] = [];
    const original = console.log;
    console.log = (...args: unknown[]) => {
      lines.push(args.map(String).join(" "));
    };
    const forgot = await request(app).post("/api/v1/auth/forgot-password").send({ email });
    const unknown = await request(app).post("/api/v1/auth/forgot-password").send({ email: "nobody.reset@gmail.com" });
    console.log = original;
    expect(forgot.status).toBe(200);
    expect(unknown.status).toBe(200);
    expect(unknown.body.message).toBe(forgot.body.message);
    const code = lines.join("\n").match(/OTP for reset\.tenant@gmail\.com: (\d{6})/)?.[1];
    expect(code).toMatch(/^\d{6}$/);

    const verified = await request(app).post("/api/v1/auth/verify-reset-code").send({ email, code });
    expect(verified.status).toBe(200);
    expect(verified.body.resetToken).toBeTruthy();

    const reset = await request(app).post("/api/v1/auth/reset-password").send({
      resetToken: verified.body.resetToken,
      password: "ResetPass1234!",
    });
    expect(reset.status).toBe(200);

    const oldLogin = await request(app).post("/api/v1/auth/login").send({ email, password });
    expect(oldLogin.status).toBe(401);
    const newLogin = await request(app).post("/api/v1/auth/login").send({ email, password: "ResetPass1234!" });
    expect(newLogin.status).toBe(200);
    expect(newLogin.body.token).toBeTruthy();
  });

  it("saves account profile and status changes together only after the edit is submitted", async () => {
    const tenant = await makeUser("staged.tenant@gmail.com", "tenant", "09170001120");
    const admin = await makeUser("staged.admin@renta.local", "admin", "09170001121");
    const adminToken = await login(admin.email);

    const unchanged = await request(app)
      .patch(`/api/v1/admin/users/${tenant._id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ firstName: tenant.firstName, lastName: tenant.lastName, email: tenant.email, phone: tenant.phone });
    expect(unchanged.status).toBe(200);
    expect((await User.findById(tenant._id))?.status).toBe("active");

    const saved = await request(app)
      .patch(`/api/v1/admin/users/${tenant._id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        firstName: "Updated",
        lastName: tenant.lastName,
        email: tenant.email,
        phone: tenant.phone,
        statusAction: "deactivate",
        statusNote: "Requested account deactivation.",
      });
    expect(saved.status).toBe(200);
    expect(saved.body.status).toBe("suspended");
    const stored = await User.findById(tenant._id);
    expect(stored?.firstName).toBe("Updated");
    expect(stored?.status).toBe("suspended");
  });

  it("exposes the authenticated account, sessions, sign-in history, and logout routes used by Settings", async () => {
    const tenant = await makeUser("settings.security@gmail.com", "tenant", "09170001118");
    const token = await login(tenant.email);
    const headers = { Authorization: `Bearer ${token}` };

    const me = await request(app).get("/api/v1/auth/me").set(headers);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(tenant.email);

    const sessions = await request(app).get("/api/v1/auth/sessions").set(headers);
    expect(sessions.status).toBe(200);
    expect(sessions.body.sessions).toHaveLength(1);
    expect(sessions.body.sessions[0].current).toBe(true);

    const history = await request(app).get("/api/v1/auth/login-history").set(headers);
    expect(history.status).toBe(200);
    expect(history.body.events.some((event: { success: boolean }) => event.success)).toBe(true);

    const otherSessions = await request(app).post("/api/v1/auth/sessions/others").set(headers);
    expect(otherSessions.status).toBe(200);
    expect(otherSessions.body.revoked).toBe(0);

    const signedOut = await request(app).post("/api/v1/auth/logout").set(headers);
    expect(signedOut.status).toBe(200);
    const afterLogout = await request(app).get("/api/v1/auth/me").set(headers);
    expect(afterLogout.status).toBe(401);
  });

  it("loads and persists authenticated user preferences through the /me routes", async () => {
    const tenant = await makeUser("preferences.tenant@gmail.com", "tenant", "09170001119");
    const token = await login(tenant.email);
    const initial = await request(app).get("/api/v1/me/preferences").set("Authorization", `Bearer ${token}`);
    expect(initial.status).toBe(200);
    expect(initial.body.preferences.theme).toBe("light");

    const saved = await request(app).patch("/api/v1/me/preferences").set("Authorization", `Bearer ${token}`).send({
      theme: "dark",
      language: "fil",
      notifications: { channels: { inApp: false } },
    });
    expect(saved.status).toBe(200);
    expect(saved.body.preferences).toMatchObject({ theme: "dark", language: "fil", notifications: { channels: { inApp: false } } });

    const reloaded = await request(app).get("/api/v1/me/preferences").set("Authorization", `Bearer ${token}`);
    expect(reloaded.body.preferences).toMatchObject({ theme: "dark", language: "fil", notifications: { channels: { inApp: false } } });
  });

  it("rejects a token after the account is deactivated", async () => {
    const tenant = await makeUser("deactivated.tenant@gmail.com", "tenant", "09170001122");
    const admin = await makeUser("deactivated.admin@renta.local", "admin", "09170001123");
    const tenantToken = await login(tenant.email);
    const adminToken = await login(admin.email);
    const before = await request(app).get("/api/v1/notifications").set("Authorization", `Bearer ${tenantToken}`);
    expect(before.status).toBe(200);

    const deactivated = await request(app)
      .patch(`/api/v1/admin/users/${tenant._id}/status`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ action: "deactivate", note: "Test deactivation." });
    expect(deactivated.status).toBe(200);

    const after = await request(app).get("/api/v1/notifications").set("Authorization", `Bearer ${tenantToken}`);
    expect(after.status).toBe(403);
    expect(after.body.code).toBe("ACCOUNT_BLOCKED");
  });

  it("approves a reservation, takes the mock payment, and marks the listing unavailable", async () => {
    const owner = await makeUser("pay.owner@gmail.com", "owner", "09170001124");
    const tenant = await makeUser("pay.tenant@gmail.com", "tenant", "09170001125");
    const admin = await makeUser("pay.admin@renta.local", "admin", "09170001126");
    const ownerToken = await login(owner.email);
    const tenantToken = await login(tenant.email);
    const adminToken = await login(admin.email);
    const listingId = await listingFor(ownerToken, "Payable room", 3000);
    const approvedListing = await request(app)
      .patch(`/api/v1/admin/listings/${listingId}/review`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ decision: "approve" });
    expect(approvedListing.status).toBe(200);

    const earlyReview = await request(app)
      .post(`/api/v1/reviews/listing/${listingId}`)
      .set("Authorization", `Bearer ${tenantToken}`)
      .send({ rating: 5, comment: "Too early." });
    expect(earlyReview.status).toBe(403);

    const reserved = await request(app)
      .post(`/api/v1/reservations/listings/${listingId}`)
      .set("Authorization", `Bearer ${tenantToken}`)
      .send({ intendedMoveIn: moveIn, requestedMoveOut: new Date(new Date(moveIn).getTime() + 180 * 24 * 60 * 60 * 1000).toISOString(), occupants: 1 });
    expect(reserved.status).toBe(201);
    const reservationId = reserved.body.reservation._id as string;

    const approved = await request(app)
      .patch(`/api/v1/reservations/${reservationId}/decision`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ decision: "approve" });
    expect(approved.status).toBe(200);
    expect(approved.body.reservation.downPaymentAmount).toBe(3000);

    const checkout = await request(app)
      .post("/api/v1/payments/checkout")
      .set("Authorization", `Bearer ${tenantToken}`)
      .send({ reservationId });
    expect(checkout.status).toBe(200);
    expect(checkout.body.amount).toBe(3000);
    const paymentId = String(checkout.body.checkoutUrl).split("/").pop();

    const paid = await request(app).post(`/api/v1/payments/mock/${paymentId}/pay`).set("Authorization", `Bearer ${tenantToken}`);
    expect(paid.status).toBe(200);
    const listing = await Listing.findById(listingId);
    expect(listing?.available).toBe(false);

    const review = await request(app)
      .post(`/api/v1/reviews/listing/${listingId}`)
      .set("Authorization", `Bearer ${tenantToken}`)
      .send({ rating: 5, comment: "Quiet and clean." });
    expect(review.status).toBe(201);
  });

  it("marks a second paid reservation as needing a refund when the listing is already taken", async () => {
    const owner = await makeUser("refund.owner@gmail.com", "owner", "09170001127");
    const first = await makeUser("refund.one@gmail.com", "tenant", "09170001128");
    const second = await makeUser("refund.two@gmail.com", "tenant", "09170001129");
    const admin = await makeUser("refund.admin@renta.local", "admin", "09170001130");
    const ownerToken = await login(owner.email);
    const firstToken = await login(first.email);
    const secondToken = await login(second.email);
    const adminToken = await login(admin.email);
    const listingId = await listingFor(ownerToken, "Refund room", 2800);
    await request(app).patch(`/api/v1/admin/listings/${listingId}/review`).set("Authorization", `Bearer ${adminToken}`).send({ decision: "approve" });

    const firstReserve = await request(app).post(`/api/v1/reservations/listings/${listingId}`).set("Authorization", `Bearer ${firstToken}`).send({ intendedMoveIn: moveIn, requestedMoveOut: new Date(new Date(moveIn).getTime() + 180 * 24 * 60 * 60 * 1000).toISOString(), occupants: 1 });
    const secondReserve = await request(app).post(`/api/v1/reservations/listings/${listingId}`).set("Authorization", `Bearer ${secondToken}`).send({ intendedMoveIn: moveIn, requestedMoveOut: new Date(new Date(moveIn).getTime() + 180 * 24 * 60 * 60 * 1000).toISOString(), occupants: 1 });
    const firstId = firstReserve.body.reservation._id as string;
    const secondId = secondReserve.body.reservation._id as string;

    await request(app).patch(`/api/v1/reservations/${firstId}/decision`).set("Authorization", `Bearer ${ownerToken}`).send({ decision: "approve" });
    const firstCheckout = await request(app).post("/api/v1/payments/checkout").set("Authorization", `Bearer ${firstToken}`).send({ reservationId: firstId });
    const firstPayment = String(firstCheckout.body.checkoutUrl).split("/").pop();
    await request(app).patch(`/api/v1/reservations/${firstId}/cancel`).set("Authorization", `Bearer ${firstToken}`);

    await request(app).patch(`/api/v1/reservations/${secondId}/decision`).set("Authorization", `Bearer ${ownerToken}`).send({ decision: "approve" });
    const secondCheckout = await request(app).post("/api/v1/payments/checkout").set("Authorization", `Bearer ${secondToken}`).send({ reservationId: secondId });
    const secondPayment = String(secondCheckout.body.checkoutUrl).split("/").pop();
    const secondPay = await request(app).post(`/api/v1/payments/mock/${secondPayment}/pay`).set("Authorization", `Bearer ${secondToken}`);
    expect(secondPay.status).toBe(200);

    const late = await request(app).post(`/api/v1/payments/mock/${firstPayment}/pay`).set("Authorization", `Bearer ${firstToken}`);
    expect(late.status).toBe(409);
    const payment = await Payment.findById(firstPayment);
    expect(payment?.status).toBe("needs_refund");
  });

  it("rejects a review before a confirmed reservation and accepts it after", async () => {
    const owner = await makeUser("review.owner@gmail.com", "owner", "09170001201");
    const tenant = await makeUser("review.tenant@gmail.com", "tenant", "09170001202");
    const admin = await makeUser("review.admin@renta.local", "admin", "09170001203");
    const ownerToken = await login(owner.email);
    const tenantToken = await login(tenant.email);
    const adminToken = await login(admin.email);
    const listingId = await listingFor(ownerToken, "Review room", 2600);
    await request(app).patch(`/api/v1/admin/listings/${listingId}/review`).set("Authorization", `Bearer ${adminToken}`).send({ decision: "approve" });

    const before = await request(app)
      .post(`/api/v1/reviews/listing/${listingId}`)
      .set("Authorization", `Bearer ${tenantToken}`)
      .send({ rating: 4, comment: "Not yet." });
    expect(before.status).toBe(403);

    const reserved = await request(app)
      .post(`/api/v1/reservations/listings/${listingId}`)
      .set("Authorization", `Bearer ${tenantToken}`)
      .send({ intendedMoveIn: moveIn, requestedMoveOut: new Date(new Date(moveIn).getTime() + 180 * 24 * 60 * 60 * 1000).toISOString(), occupants: 1 });
    const reservationId = reserved.body.reservation._id as string;
    await request(app).patch(`/api/v1/reservations/${reservationId}/decision`).set("Authorization", `Bearer ${ownerToken}`).send({ decision: "approve" });
    const checkout = await request(app).post("/api/v1/payments/checkout").set("Authorization", `Bearer ${tenantToken}`).send({ reservationId });
    const paymentId = String(checkout.body.checkoutUrl).split("/").pop();
    await request(app).post(`/api/v1/payments/mock/${paymentId}/pay`).set("Authorization", `Bearer ${tenantToken}`);

    const after = await request(app)
      .post(`/api/v1/reviews/listing/${listingId}`)
      .set("Authorization", `Bearer ${tenantToken}`)
      .send({ rating: 4, comment: "Quiet stay." });
    expect(after.status).toBe(201);
  });

  it("ignores verified, available, ownerId, and archivedAt on listing update", async () => {
    const owner = await makeUser("fields.owner@gmail.com", "owner", "09170001204");
    const other = await makeUser("fields.other@gmail.com", "owner", "09170001205");
    const admin = await makeUser("fields.admin@renta.local", "admin", "09170001206");
    const ownerToken = await login(owner.email);
    const adminToken = await login(admin.email);
    const listingId = await listingFor(ownerToken, "Field guard", 2500);
    await request(app).patch(`/api/v1/admin/listings/${listingId}/review`).set("Authorization", `Bearer ${adminToken}`).send({ decision: "approve" });

    const updated = await request(app).put(`/api/v1/listings/${listingId}`).set("Authorization", `Bearer ${ownerToken}`).send({
      verified: false,
      available: false,
      ownerId: String(other._id),
      archivedAt: new Date().toISOString(),
    });
    expect(updated.status).toBe(200);
    const stored = await Listing.findById(listingId);
    expect(stored?.verified).toBe(true);
    expect(stored?.available).toBe(true);
    expect(String(stored?.ownerId)).toBe(String(owner._id));
    expect(stored?.archivedAt ?? null).toBeNull();
  });

  it("hides unverified and pending-owner listings and rejects a reservation", async () => {
    const owner = await makeUser("hidden.owner@gmail.com", "owner", "09170001207");
    const tenant = await makeUser("hidden.tenant@gmail.com", "tenant", "09170001208");
    const pending = await makeUser("hidden.pending@gmail.com", "owner", "09170001210");
    pending.status = "pending";
    await pending.save();
    const ownerToken = await login(owner.email);
    const tenantToken = await login(tenant.email);
    const pendingToken = await login(pending.email);

    const unverifiedId = await listingFor(ownerToken, "Hidden room", 1800);
    const pendingId = await listingFor(pendingToken, "Pending owner room", 1900);
    await Listing.findByIdAndUpdate(pendingId, { verified: true });

    const list = await request(app).get("/api/v1/listings?limit=50");
    const ids = (list.body.listings as { _id: string }[]).map((item) => item._id);
    expect(ids).not.toContain(unverifiedId);
    expect(ids).not.toContain(pendingId);
    expect((await request(app).get(`/api/v1/listings/${unverifiedId}`)).status).toBe(404);
    expect((await request(app).get(`/api/v1/listings/${pendingId}`)).status).toBe(404);

    const reserveUnverified = await request(app)
      .post(`/api/v1/reservations/listings/${unverifiedId}`)
      .set("Authorization", `Bearer ${tenantToken}`)
      .send({ intendedMoveIn: moveIn, requestedMoveOut: new Date(new Date(moveIn).getTime() + 180 * 24 * 60 * 60 * 1000).toISOString(), occupants: 1 });
    const reservePending = await request(app)
      .post(`/api/v1/reservations/listings/${pendingId}`)
      .set("Authorization", `Bearer ${tenantToken}`)
      .send({ intendedMoveIn: moveIn, requestedMoveOut: new Date(new Date(moveIn).getTime() + 180 * 24 * 60 * 60 * 1000).toISOString(), occupants: 1 });
    expect(reserveUnverified.status).toBe(409);
    expect(reservePending.status).toBe(409);
  });

  it("filters public listings by exact barangay", async () => {
    const owner = await makeUser("brgy.owner@gmail.com", "owner", "09170001230");
    const admin = await makeUser("brgy.admin@renta.local", "admin", "09170001231");
    const ownerToken = await login(owner.email);
    const adminToken = await login(admin.email);
    const ilayaId = await listingFor(ownerToken, "Ilaya filter room", 2100, "Ilaya");
    const camilmilId = await listingFor(ownerToken, "Camilmil filter room", 2200, "Camilmil");
    await request(app).patch(`/api/v1/admin/listings/${ilayaId}/review`).set("Authorization", `Bearer ${adminToken}`).send({ decision: "approve" });
    await request(app).patch(`/api/v1/admin/listings/${camilmilId}/review`).set("Authorization", `Bearer ${adminToken}`).send({ decision: "approve" });

    const ilaya = await request(app).get("/api/v1/listings?barangay=ilaya&limit=50");
    expect(ilaya.status).toBe(200);
    expect(ilaya.body).toMatchObject({ page: 1, limit: 50 });
    const ilayaIds = (ilaya.body.listings as { _id: string; barangay: string }[]).map((item) => item._id);
    expect(ilayaIds).toContain(ilayaId);
    expect(ilayaIds).not.toContain(camilmilId);
    expect((ilaya.body.listings as { barangay: string }[]).every((item) => item.barangay === "Ilaya")).toBe(true);

    const camilmil = await request(app).get("/api/v1/listings?barangay=Camilmil&limit=50");
    const camilmilIds = (camilmil.body.listings as { _id: string }[]).map((item) => item._id);
    expect(camilmilIds).toContain(camilmilId);
    expect(camilmilIds).not.toContain(ilayaId);

    const invalid = await request(app).get("/api/v1/listings?barangay=NotABarangay");
    expect(invalid.status).toBe(400);

    const ignored = await request(app).get("/api/v1/listings?barangay=&limit=50");
    expect(ignored.status).toBe(200);
    const ignoredIds = (ignored.body.listings as { _id: string }[]).map((item) => item._id);
    expect(ignoredIds).toContain(ilayaId);
    expect(ignoredIds).toContain(camilmilId);
  });

  it("charges the snapshotted down payment after the owner raises or lowers the price", async () => {
    const owner = await makeUser("snap.owner@gmail.com", "owner", "09170001211");
    const tenant = await makeUser("snap.tenant@gmail.com", "tenant", "09170001212");
    const admin = await makeUser("snap.admin@renta.local", "admin", "09170001213");
    const ownerToken = await login(owner.email);
    const tenantToken = await login(tenant.email);
    const adminToken = await login(admin.email);
    const listingId = await listingFor(ownerToken, "Snapshot room", 4000);
    await request(app).patch(`/api/v1/admin/listings/${listingId}/review`).set("Authorization", `Bearer ${adminToken}`).send({ decision: "approve" });
    const reserved = await request(app)
      .post(`/api/v1/reservations/listings/${listingId}`)
      .set("Authorization", `Bearer ${tenantToken}`)
      .send({ intendedMoveIn: moveIn, requestedMoveOut: new Date(new Date(moveIn).getTime() + 180 * 24 * 60 * 60 * 1000).toISOString(), occupants: 1 });
    const reservationId = reserved.body.reservation._id as string;
    const approved = await request(app)
      .patch(`/api/v1/reservations/${reservationId}/decision`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ decision: "approve" });
    expect(approved.body.reservation.downPaymentAmount).toBe(4000);

    await request(app).put(`/api/v1/listings/${listingId}`).set("Authorization", `Bearer ${ownerToken}`).send({ price: 9000 });
    const raised = await request(app).post("/api/v1/payments/checkout").set("Authorization", `Bearer ${tenantToken}`).send({ reservationId });
    expect(raised.status).toBe(200);
    expect(raised.body.amount).toBe(4000);

    await request(app).put(`/api/v1/listings/${listingId}`).set("Authorization", `Bearer ${ownerToken}`).send({ price: 1500 });
    const lowered = await request(app).post("/api/v1/payments/checkout").set("Authorization", `Bearer ${tenantToken}`).send({ reservationId });
    expect(lowered.status).toBe(200);
    expect(lowered.body.amount).toBe(4000);
  });

  it("refuses to remove a listing that has a confirmed reservation", async () => {
    const owner = await makeUser("keep.owner@gmail.com", "owner", "09170001214");
    const tenant = await makeUser("keep.tenant@gmail.com", "tenant", "09170001215");
    const admin = await makeUser("keep.admin@renta.local", "admin", "09170001216");
    const ownerToken = await login(owner.email);
    const tenantToken = await login(tenant.email);
    const adminToken = await login(admin.email);
    const listingId = await listingFor(ownerToken, "Keep room", 3100);
    await request(app).patch(`/api/v1/admin/listings/${listingId}/review`).set("Authorization", `Bearer ${adminToken}`).send({ decision: "approve" });
    const reserved = await request(app)
      .post(`/api/v1/reservations/listings/${listingId}`)
      .set("Authorization", `Bearer ${tenantToken}`)
      .send({ intendedMoveIn: moveIn, requestedMoveOut: new Date(new Date(moveIn).getTime() + 180 * 24 * 60 * 60 * 1000).toISOString(), occupants: 1 });
    const reservationId = reserved.body.reservation._id as string;
    await request(app).patch(`/api/v1/reservations/${reservationId}/decision`).set("Authorization", `Bearer ${ownerToken}`).send({ decision: "approve" });
    const checkout = await request(app).post("/api/v1/payments/checkout").set("Authorization", `Bearer ${tenantToken}`).send({ reservationId });
    const paymentId = String(checkout.body.checkoutUrl).split("/").pop();
    await request(app).post(`/api/v1/payments/mock/${paymentId}/pay`).set("Authorization", `Bearer ${tenantToken}`);

    const removed = await request(app).delete(`/api/v1/listings/${listingId}`).set("Authorization", `Bearer ${ownerToken}`);
    expect(removed.status).toBe(200);
    const stored = await Listing.findById(listingId);
    expect(stored?.archivedAt ?? null).not.toBeNull();
    const payment = await Payment.findById(paymentId);
    expect(payment?.status).toBe("needs_refund");
  });

  it("stops a normal admin from deactivating a superadmin", async () => {
    const admin = await makeUser("guard.admin@renta.local", "admin", "09170001131");
    const superadmin = await makeUser("guard.super@renta.local", "superadmin", "09170001132");
    const adminToken = await login(admin.email);
    const response = await request(app)
      .patch(`/api/v1/admin/users/${superadmin._id}/status`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ action: "deactivate", note: "Should fail." });
    expect(response.status).toBe(403);
    const stored = await User.findById(superadmin._id);
    expect(stored?.status).toBe("active");
  });

  it("rejects a 360 photo that is not 2:1, and a listing without panoramas has no tour", async () => {
    const owner = await makeUser("tour.owner@gmail.com", "owner", "09170001220");
    const admin = await makeUser("tour.admin@renta.local", "admin", "09170001221");
    const ownerToken = await login(owner.email);
    const adminToken = await login(admin.email);
    const square = encodeEquirectJpeg(16, 16, () => [20, 40, 60]);
    const wide = encodeEquirectJpeg(32, 16, () => [20, 120, 180]);

    const rejected = await request(app)
      .post("/api/v1/listings/panorama")
      .set("Authorization", `Bearer ${ownerToken}`)
      .attach("photo", square, "square.jpg");
    expect(rejected.status).toBe(400);

    const accepted = await request(app)
      .post("/api/v1/listings/panorama")
      .set("Authorization", `Bearer ${ownerToken}`)
      .attach("photo", wide, "room.jpg");
    expect(accepted.status).toBe(201);
    expect(String(accepted.body.imageUrl)).toContain("/api/v1/media/listings/");

    const listingId = await listingFor(ownerToken, "No tour room", 1800);
    await request(app).patch(`/api/v1/admin/listings/${listingId}/review`).set("Authorization", `Bearer ${adminToken}`).send({ decision: "approve" });
    const plain = await request(app).get(`/api/v1/listings/${listingId}`);
    expect(plain.status).toBe(200);
    expect(plain.body.listing.panoramas ?? []).toHaveLength(0);
    expect(plain.body.virtualTour).toBeNull();
    const detail = fs.readFileSync(path.resolve(__dirname, "../../../client/src/pages/ListingDetail.tsx"), "utf8");
    expect(detail).toContain("hasRoomTour(listing.panoramas) && (");
    expect(detail).toContain("Inside the room");
    expect(detail).toContain("publishedTour && (");
    expect(detail).toContain("Take Virtual Tour");

    const kept = await request(app).put(`/api/v1/listings/${listingId}`).set("Authorization", `Bearer ${ownerToken}`).send({
      panoramas: [{ label: "Living room", url: accepted.body.imageUrl }],
    });
    expect(kept.status).toBe(200);
    expect(kept.body.listing.verified).toBe(true);
    expect(kept.body.listing.panoramas).toHaveLength(1);
  });

  it("keeps a phone tour private until it is published, and blocks other owners", async () => {
    expect(isFullSphere(2000, 1000)).toBe(true);
    expect(isFullSphere(2000, 800)).toBe(false);
    expect(isFullSphere(256, 128)).toBe(false);

    const owner = await makeUser("phone.owner@gmail.com", "owner", "09170001230");
    const other = await makeUser("phone.other@gmail.com", "owner", "09170001231");
    const tenant = await makeUser("phone.tenant@gmail.com", "tenant", "09170001232");
    const admin = await makeUser("phone.admin@renta.local", "admin", "09170001233");
    const ownerToken = await login(owner.email);
    const otherToken = await login(other.email);
    const tenantToken = await login(tenant.email);
    const adminToken = await login(admin.email);
    const listingId = await listingFor(ownerToken, "Phone tour room", 2200);

    const tooFew = await request(app)
      .post(`/api/v1/listings/${listingId}/tour/stitch`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .field("roomName", "Living Room")
      .attach("photos", encodeEquirectJpeg(16, 16, () => [1, 2, 3]), "a.jpg");
    expect(tooFew.status).toBe(400);

    const stranger = await request(app)
      .post(`/api/v1/listings/${listingId}/tour/stitch`)
      .set("Authorization", `Bearer ${otherToken}`)
      .field("roomName", "Living Room");
    expect(stranger.status).toBe(403);

    const tenantTry = await request(app).get(`/api/v1/listings/${listingId}/tour`).set("Authorization", `Bearer ${tenantToken}`);
    expect(tenantTry.status).toBe(403);

    await VirtualTour.create({
      listingId,
      createdBy: owner._id,
      status: "draft",
      scenes: [{
        roomName: "Living Room",
        panoramaUrl: "http://localhost:5000/api/v1/media/listings/demo.jpg",
        thumbnailUrl: "http://localhost:5000/api/v1/media/listings/demo-thumb.jpg",
        initialYaw: 0,
        initialPitch: 0,
        initialHfov: 100,
      }],
      hotspots: [],
    });

    await request(app).patch(`/api/v1/admin/listings/${listingId}/review`).set("Authorization", `Bearer ${adminToken}`).send({ decision: "approve" });
    const hidden = await request(app).get(`/api/v1/listings/${listingId}`);
    expect(hidden.status).toBe(200);
    expect(hidden.body.virtualTour).toBeNull();

    const published = await request(app).put(`/api/v1/listings/${listingId}/tour`).set("Authorization", `Bearer ${ownerToken}`).send({ status: "published" });
    expect(published.status).toBe(200);
    expect(published.body.tour.status).toBe("published");

    const visible = await request(app).get(`/api/v1/listings/${listingId}`);
    expect(visible.body.virtualTour.scenes).toHaveLength(1);
    expect(visible.body.listing.verified).toBe(true);

    const blocked = await request(app).put(`/api/v1/listings/${listingId}/tour`).set("Authorization", `Bearer ${otherToken}`).send({ status: "draft" });
    expect(blocked.status).toBe(403);
    const still = await VirtualTour.findOne({ listingId });
    expect(still?.status).toBe("published");
  });

  it("disapproving a listing leaves the owner account active", async () => {
    const owner = await makeUser("listing-ban.owner@gmail.com", "owner", "09170001300");
    const admin = await makeUser("listing-ban.admin@renta.local", "admin", "09170001301");
    const ownerToken = await login(owner.email);
    const adminToken = await login(admin.email);
    const listingId = await listingFor(ownerToken, "Should not ban owner", 2400);

    const disapproved = await request(app)
      .patch(`/api/v1/admin/listings/${listingId}/review`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ decision: "disapprove", note: "Photo is unclear." });
    expect(disapproved.status).toBe(200);
    expect(disapproved.body.verified).toBe(false);

    const storedOwner = await User.findById(owner._id);
    expect(storedOwner?.status).toBe("active");
    const storedListing = await Listing.findById(listingId);
    expect(storedListing?.verified).toBe(false);
    expect(storedListing?.reviewNote).toBe("Photo is unclear.");
  });

it("limits admin audit logs to the admin's own activity", async () => {
  const admin = await makeUser("audit.guard.admin@renta.local", "admin", "09170001302");
  const otherAdmin = await makeUser("audit.guard.other@renta.local", "admin", "09170001304");
  const superadmin = await makeUser("audit.guard.super@renta.local", "superadmin", "09170001303");

  const adminToken = await login(admin.email);
  const superToken = await login(superadmin.email);
  await AuditLog.create([
    { actorId: admin._id, actorName: "Audit Admin", action: "Reviewed listing", targetType: "listing", targetId: admin._id, targetLabel: "Audit room" },
    { actorId: otherAdmin._id, actorName: "Other Admin", action: "Reviewed listing", targetType: "listing", targetId: otherAdmin._id, targetLabel: "Other room" },
  ]);

  const adminResponse = await request(app)
    .get("/api/v1/admin/audit")
    .set("Authorization", `Bearer ${adminToken}`);

  expect(adminResponse.status).toBe(200);
  expect(adminResponse.body.entries).toBeDefined();
  expect(
    adminResponse.body.entries.every((entry: { actorId: string }) =>
      String(entry.actorId) === String(admin._id)
    )
  ).toBe(true);

  const superResponse = await request(app)
    .get("/api/v1/superadmin/audit")
    .set("Authorization", `Bearer ${superToken}`);

    expect(superResponse.status).toBe(200);
    expect(superResponse.body.entries).toBeDefined();
    expect(
      superResponse.body.entries.some(
        (entry: { actorId: string }) => String(entry.actorId) === String(admin._id)
      )
    ).toBe(true);
    expect(
      superResponse.body.entries.some(
        (entry: { actorId: string }) => String(entry.actorId) === String(otherAdmin._id)
      )
).toBe(true);

  const otherAdminResponse = await request(app)
    .get("/api/v1/admin/audit")
    .set("Authorization", `Bearer ${await login(otherAdmin.email)}`);

  expect(otherAdminResponse.status).toBe(200);
  expect(
    otherAdminResponse.body.entries.every((entry: { actorId: string }) =>
      String(entry.actorId) === String(otherAdmin._id)
    )
  ).toBe(true);
});
});